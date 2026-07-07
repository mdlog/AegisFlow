import { describe, it, expect } from "vitest";
import { fundAndSettle } from "../flow.js";
import { partyForRole } from "../parties.js";
import { queryAcs } from "../ledger/client.js";

// Authoritative proof: the atomic Delivery-versus-Payment runs against a REAL
// Canton node over the JSON Ledger API v2 — not just in-memory Daml Script.
// Requires a freshly seeded node: ./scripts/verify-live.sh --keep

describe("atomic DvP on a live Canton node", () => {
  it("funds DEAL-2041: title → funder, 48000 cETH → issuer, funder keeps the change, all atomic", async () => {
    const funder = partyForRole("funder"); // Blackpine
    const res = await fundAndSettle("DEAL-2041");

    // delivery leg: invoice title moved to the funder
    expect(res.invoiceOwner).toBe(funder);
    // payment leg: the supplier received exactly the discounted ask
    expect(res.askAmount).toBe(48000);
    expect(res.issuerCeth).toBe(48000);
    // funder keeps the change from its 250,000 cETH holding
    expect(res.funderChange).toBe(250000 - 48000);

    // the offer is consumed — no FactoringProposal for DEAL-2041 remains
    const stillOffered = (await queryAcs()).some(
      (c) => c.templateId.includes("FactoringProposal") && c.payload.dealId === "DEAL-2041",
    );
    expect(stillOffered).toBe(false);
  });
});
