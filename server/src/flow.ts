// The AegisFlow factoring flow, executed against a live ledger over the JSON
// Ledger API v2. This is the real, on-ledger equivalent of the in-memory Daml
// Script `testFactoringHappyPath`: an invited funder funds a verified invoice
// with cETH, and the operator settles the two legs atomically.
//
// Disclosure notes (single-participant dev node):
//  - Accept is submitted by the funder, who is NOT a stakeholder of the
//    registry's CethRules → we pass it as a disclosed contract (the token
//    standard's mechanism; blob comes from an ACS query as the registry).
//  - Settle is submitted by the registry, who is NOT a stakeholder of the
//    VerifiedInvoice being reassigned → we readAs the issuer so the operator's
//    submission can see it. In production (multi-participant) this becomes an
//    explicit disclosure of that invoice to the operator.
import { queryAcs, submitAndWait } from "./ledger/client.js";
import { LedgerError } from "./ledger/types.js";
import { partyForRole, registryParty } from "./parties.js";

const entity = (t: string) => t.split(":")[2] ?? "";
const moduleOf = (t: string) => t.split(":")[1] ?? "";
const num = (x: unknown) => parseFloat(String(x));
const isCeth = (t: string) => moduleOf(t) === "AegisFlow.Token" && entity(t) === "Ceth";

function findCreated(resp: any, ent: string): string | undefined {
  for (const e of resp?.transaction?.events ?? []) {
    const ce = e.CreatedEvent;
    if (ce && entity(ce.templateId) === ent) return ce.contractId;
  }
  return undefined;
}

/** Sum of a party's unlocked cETH (its own `Ceth` holdings). */
async function sumCeth(party: string): Promise<number> {
  const acs = await queryAcs({ party });
  return acs
    .filter((c) => isCeth(c.templateId) && c.payload?.holding?.owner === party)
    .reduce((s, c) => s + num(c.payload.holding.amount), 0);
}

export interface FundResult {
  dealId: string;
  invoiceOwner: string; // party that now holds title (the funder)
  issuerCeth: number; // cETH the supplier received (= askAmount)
  funderChange: number; // funder's remaining unlocked cETH
  askAmount: number;
}

/** Fund `dealId` as the funder, then settle atomically as the registry. */
export async function fundAndSettle(dealId: string): Promise<FundResult> {
  const registry = registryParty();
  const funder = partyForRole("funder");

  // 1. locate the proposal (as funder) and the funder's cETH holdings
  const funderAcs = await queryAcs({ party: funder });
  const proposal = funderAcs.find(
    (c) => entity(c.templateId) === "FactoringProposal" && c.payload.dealId === dealId,
  );
  if (!proposal) {
    throw new LedgerError(404, "deal-not-found", `no FactoringProposal ${dealId} visible to the funder`);
  }
  const pkg = proposal.templateId.split(":")[0];
  const tid = (moduleEntity: string) => `${pkg}:AegisFlow.${moduleEntity}`;
  const issuer: string = proposal.payload.issuer;
  const askAmount = num(proposal.payload.askAmount);
  const faceAmount = num(proposal.payload.faceAmount);

  const inputHoldingCids = funderAcs
    .filter((c) => isCeth(c.templateId) && c.payload?.holding?.owner === funder)
    .map((c) => c.contractId);
  if (!inputHoldingCids.length) {
    throw new LedgerError(409, "no-holdings", "funder has no cETH to allocate");
  }

  // 2. CethRules (registry-signed) → disclosure blob
  const rules = (await queryAcs({ party: registry })).find((c) => entity(c.templateId) === "CethRules");
  if (!rules || !rules.createdEventBlob) {
    throw new LedgerError(404, "rules-not-found", "CethRules (allocation factory) not found / no disclosure blob");
  }

  // 3. accept as funder → locks cETH into an Allocation + creates the escrow
  const acceptResp = await submitAndWait({
    actAs: [funder],
    commands: [{
      ExerciseCommand: {
        templateId: proposal.templateId,
        contractId: proposal.contractId,
        choice: "FactoringProposal_Accept",
        choiceArgument: { funder, cethRulesCid: rules.contractId, inputHoldingCids },
      },
    }],
    disclosed: [{ templateId: rules.templateId, contractId: rules.contractId, createdEventBlob: rules.createdEventBlob }],
  });
  const escrowCid = findCreated(acceptResp, "EscrowSettlement");
  if (!escrowCid) {
    throw new LedgerError(500, "no-escrow", "accept did not produce an EscrowSettlement");
  }

  // 4. settle atomically as the registry (readAs issuer to see the invoice)
  await submitAndWait({
    actAs: [registry],
    readAs: [issuer],
    commands: [{
      ExerciseCommand: {
        templateId: tid("Settlement:EscrowSettlement"),
        contractId: escrowCid,
        choice: "EscrowSettlement_Settle",
        choiceArgument: {},
      },
    }],
  });

  // 5. observe the atomic outcome
  const invNow = (await queryAcs({ party: funder })).find(
    (c) => entity(c.templateId) === "VerifiedInvoice" && num(c.payload.faceAmount) === faceAmount && c.payload.owner === funder,
  );
  return {
    dealId,
    invoiceOwner: invNow?.payload.owner ?? "(title not held by funder)",
    issuerCeth: await sumCeth(issuer),
    funderChange: await sumCeth(funder),
    askAmount,
  };
}
