import { describe, it, expect } from "vitest";
import { getLedgerEnd, queryAcs, submitAndWait } from "./client.js";
import { partyForRole } from "../parties.js";

// Requires a running, seeded node: ./scripts/verify-live.sh --keep

const isFactoringProposal = (t: string) => t.includes("AegisFlow.Factoring:FactoringProposal");

describe("JSON Ledger API v2 client (live node)", () => {
  it("reads a positive ledger end", async () => {
    expect(await getLedgerEnd()).toBeGreaterThan(0);
  });

  it("admin-wide ACS query returns the seeded factoring offers", async () => {
    const acs = await queryAcs();
    const deals = acs.filter((c) => isFactoringProposal(c.templateId)).map((c) => c.payload.dealId);
    expect(deals).toEqual(expect.arrayContaining(["DEAL-2041", "DEAL-2035"]));
  });

  it("enforces selective disclosure: funder sees its own deal, not the Kestrel-only one", async () => {
    const funder = partyForRole("funder"); // Blackpine
    const acs = await queryAcs({ party: funder });
    const deals = acs.filter((c) => isFactoringProposal(c.templateId)).map((c) => c.payload.dealId);
    expect(deals).toContain("DEAL-2041"); // Blackpine is an invited funder
    expect(deals).not.toContain("DEAL-2035"); // disclosed only to Kestrel — ledger hides it
  });

  it("round-trips a create then archive via submitAndWait", async () => {
    const supplier = partyForRole("supplier"); // Meridian (issuer)
    const acs = await queryAcs();
    const pkgId = acs[0].templateId.split(":")[0];
    const proposalTid = `${pkgId}:AegisFlow.Invoice:InvoiceProposal`;
    const verifier = acs.find((c) => c.templateId.includes("Invoice:InvoiceProposal"))?.payload.verifier
      ?? acs.find((c) => c.payload?.verifier)?.payload.verifier;

    const invoiceId = `INV-CLIENTTEST-${Date.now()}`;
    await submitAndWait({
      actAs: [supplier],
      commands: [{
        CreateCommand: {
          templateId: proposalTid,
          createArguments: {
            issuer: supplier, verifier, invoiceId,
            debtorRef: "PO-CLIENTTEST", faceAmount: "1000.0",
            dueDate: "2027-01-01T00:00:00Z",
          },
        },
      }],
    });

    const created = (await queryAcs()).find((c) => c.payload?.invoiceId === invoiceId);
    expect(created).toBeDefined();

    await submitAndWait({
      actAs: [supplier],
      commands: [{ ExerciseCommand: { templateId: proposalTid, contractId: created!.contractId, choice: "Archive", choiceArgument: {} } }],
    });

    const afterArchive = (await queryAcs()).find((c) => c.payload?.invoiceId === invoiceId);
    expect(afterArchive).toBeUndefined();
  });
});
