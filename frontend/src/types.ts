// Domain model for AegisFlow's UI. These mirror the Daml contracts
// (AegisFlow.Invoice / Factoring / Settlement / Token) but in a clean,
// UI-friendly shape. The LedgerService (data/mockLedger.ts) maps ledger
// contracts to these; swapping the mock for the real backend/JSON-API keeps
// the UI unchanged.

export type Role = "supplier" | "funder" | "auditor";

export interface Party {
  id: string; // Daml Party id (a.k.a. cryptographic identity on-ledger)
  label: string; // human display name
}

export type InvoiceStatus =
  | "draft" // proposed by supplier, awaiting verifier
  | "verified" // co-signed VerifiedInvoice, idle
  | "offered" // a FactoringProposal exists
  | "funded" // a funder accepted; escrow created / settled
  | "expired"; // offer window passed without funding

export interface Invoice {
  id: string; // invoiceId
  contractId?: string; // on-ledger cid (when live)
  debtorRef: string;
  supplier: Party; // issuer
  buyer: Party; // verifier
  owner: Party; // current title holder (supplier, then funder after settlement)
  faceAmount: number; // USD face value
  dueDate: string; // ISO
  status: InvoiceStatus;
}

export interface FactoringOffer {
  id: string; // dealId
  invoiceId: string;
  supplier: Party;
  invitedFunders: Party[]; // selective disclosure set
  faceAmount: number;
  askAmount: number; // discounted cETH price
  expiresAt: string; // ISO
}

export interface Settlement {
  id: string;
  invoiceId: string;
  dealId: string;
  supplier: Party;
  funder: Party;
  askAmount: number; // cETH paid
  settledAt: string; // ISO
  txId: string; // synthetic tx id
}

// A cETH holding (CIP-0056 Holding), UTXO-style.
export interface Holding {
  contractId: string;
  owner: Party;
  amount: number; // cETH
  locked: boolean; // allocated into a settlement
}

export interface Portfolio {
  cethAvailable: number;
  cethLocked: number;
}

export const discountRate = (o: FactoringOffer) =>
  (o.faceAmount - o.askAmount) / o.faceAmount;
