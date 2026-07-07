// In-memory LedgerService seeded with a realistic factoring book. Every method
// is role-scoped to model Canton's need-to-know privacy: a funder only sees the
// offers disclosed to them; an auditor sees custody history but not strategy.
//
// This is the swap point for a real deployment: replace the method bodies with
// calls to the Spring Boot backend (OpenAPI) or the Ledger JSON API v2. The
// component tree never changes.

import type {
  FactoringOffer, Holding, Invoice, Party, Portfolio, Role, Settlement,
} from "../types";

// ---- parties --------------------------------------------------------------
const P = (id: string, label: string): Party => ({ id, label });

export const REGISTRY = P("AegisRegistry::1220e8b2…9c41", "AegisFlow Registry");
export const SUPPLIERS = {
  meridian: P("Meridian::12207af1…3d1b", "Meridian Components GmbH"),
  volta: P("Volta::1220bb09…7e42", "Volta Textiles Ltd"),
};
export const BUYERS = {
  aero: P("Continental::12203a32…f1e9", "Continental Aerospace"),
  hansa: P("Hansa::12206fe8…a217", "Hansa Retail Group"),
};
export const FUNDERS = {
  blackpine: P("Blackpine::1220a9f3…c41e", "Blackpine Capital"),
  kestrel: P("Kestrel::122093c9…4b3d", "Kestrel Yield Fund"),
  aurora: P("Aurora::12206fe8…d8ce", "Aurora Credit Partners"),
};
export const AUDITOR = P("Regulator::12204ded…6b25", "EU Trade Finance Observer");

// the logged-in identity per role (in a real app this comes from Keycloak/wallet)
export const ME: Record<Role, Party> = {
  supplier: SUPPLIERS.meridian,
  funder: FUNDERS.blackpine,
  auditor: AUDITOR,
};

// ---- seed -----------------------------------------------------------------
const iso = (daysFromNow: number) => new Date(Date.now() + daysFromNow * 86400000).toISOString();

let invoices: Invoice[] = [
  {
    id: "INV-2041", debtorRef: "PO-CA-88213", supplier: SUPPLIERS.meridian, buyer: BUYERS.aero,
    owner: SUPPLIERS.meridian, faceAmount: 50000, dueDate: iso(90), status: "offered",
  },
  {
    id: "INV-2038", debtorRef: "PO-CA-88190", supplier: SUPPLIERS.meridian, buyer: BUYERS.aero,
    owner: FUNDERS.blackpine, faceAmount: 128000, dueDate: iso(61), status: "funded",
  },
  {
    id: "INV-2035", debtorRef: "PO-HR-40021", supplier: SUPPLIERS.meridian, buyer: BUYERS.hansa,
    owner: SUPPLIERS.meridian, faceAmount: 42500, dueDate: iso(45), status: "verified",
  },
  {
    id: "INV-2044", debtorRef: "PO-CA-88240", supplier: SUPPLIERS.meridian, buyer: BUYERS.aero,
    owner: SUPPLIERS.meridian, faceAmount: 76000, dueDate: iso(120), status: "draft",
  },
  {
    id: "INV-2029", debtorRef: "PO-HR-39980", supplier: SUPPLIERS.meridian, buyer: BUYERS.hansa,
    owner: FUNDERS.kestrel, faceAmount: 61000, dueDate: iso(30), status: "funded",
  },
  {
    id: "INV-1998", debtorRef: "PO-CA-87765", supplier: SUPPLIERS.volta, buyer: BUYERS.aero,
    owner: SUPPLIERS.volta, faceAmount: 33000, dueDate: iso(-3), status: "expired",
  },
];

let offers: FactoringOffer[] = [
  {
    id: "DEAL-2041", invoiceId: "INV-2041", supplier: SUPPLIERS.meridian,
    invitedFunders: [FUNDERS.blackpine, FUNDERS.aurora],
    faceAmount: 50000, askAmount: 48000, expiresAt: iso(2),
  },
  {
    // disclosed only to Kestrel — invisible to Blackpine (privacy demo)
    id: "DEAL-2035", invoiceId: "INV-2035", supplier: SUPPLIERS.meridian,
    invitedFunders: [FUNDERS.kestrel],
    faceAmount: 42500, askAmount: 40120, expiresAt: iso(4),
  },
];

let settlements: Settlement[] = [
  {
    id: "STL-2038", invoiceId: "INV-2038", dealId: "DEAL-2038", supplier: SUPPLIERS.meridian,
    funder: FUNDERS.blackpine, askAmount: 122880, settledAt: iso(-6), txId: "0x8d200ba0…dbec79",
  },
  {
    id: "STL-2029", invoiceId: "INV-2029", dealId: "DEAL-2029", supplier: SUPPLIERS.meridian,
    funder: FUNDERS.kestrel, askAmount: 58560, settledAt: iso(-11), txId: "0x3a3228a8…c34f10",
  },
];

const holdings: Record<string, Holding[]> = {
  [FUNDERS.blackpine.id]: [
    { contractId: "00c1…a1", owner: FUNDERS.blackpine, amount: 250000, locked: false },
  ],
};

// ---- reactive store -------------------------------------------------------
type Sub = () => void;
const subs = new Set<Sub>();
const emit = () => subs.forEach((s) => s());
export const subscribe = (cb: Sub) => { subs.add(cb); return () => { subs.delete(cb); }; };

const eq = (a: Party, b: Party) => a.id === b.id;

// ---- role-scoped reads ----------------------------------------------------
export const listInvoicesFor = (role: Role, me: Party): Invoice[] => {
  if (role === "supplier") return invoices.filter((i) => eq(i.supplier, me));
  if (role === "auditor") return invoices.filter((i) => i.status !== "draft"); // verified+ only
  // funder: invoices they now own (funded to them)
  return invoices.filter((i) => eq(i.owner, me));
};

// selective disclosure: a funder sees only offers they were invited to
export const listOffersFor = (me: Party): FactoringOffer[] =>
  offers.filter((o) => o.invitedFunders.some((f) => eq(f, me)));

// count of offers a funder is NOT party to (shown as "sealed" for the privacy story)
export const sealedOfferCount = (me: Party): number =>
  offers.filter((o) => !o.invitedFunders.some((f) => eq(f, me))).length;

export const listSettlements = (): Settlement[] =>
  [...settlements].sort((a, b) => +new Date(b.settledAt) - +new Date(a.settledAt));

export const portfolioFor = (me: Party): Portfolio => {
  const hs = holdings[me.id] ?? [];
  return {
    cethAvailable: hs.filter((h) => !h.locked).reduce((s, h) => s + h.amount, 0),
    cethLocked: hs.filter((h) => h.locked).reduce((s, h) => s + h.amount, 0),
  };
};

export const invoiceById = (id: string) => invoices.find((i) => i.id === id);

// ---- mutations ------------------------------------------------------------
export const createInvoice = (input: {
  debtorRef: string; buyer: Party; faceAmount: number; dueDate: string;
}) => {
  const n = 2045 + invoices.filter((i) => i.status === "draft").length;
  invoices = [
    {
      id: `INV-${n}`, debtorRef: input.debtorRef, supplier: SUPPLIERS.meridian, buyer: input.buyer,
      owner: SUPPLIERS.meridian, faceAmount: input.faceAmount, dueDate: input.dueDate, status: "draft",
    },
    ...invoices,
  ];
  emit();
};

export const verifyInvoice = (id: string) => {
  invoices = invoices.map((i) => (i.id === id ? { ...i, status: "verified" } : i));
  emit();
};

export const offerInvoice = (input: {
  invoiceId: string; invitedFunders: Party[]; askAmount: number; expiresDays: number;
}) => {
  const inv = invoiceById(input.invoiceId);
  if (!inv) return;
  offers = [
    {
      id: `DEAL-${input.invoiceId.replace("INV-", "")}`, invoiceId: input.invoiceId,
      supplier: SUPPLIERS.meridian, invitedFunders: input.invitedFunders,
      faceAmount: inv.faceAmount, askAmount: input.askAmount, expiresAt: iso(input.expiresDays),
    },
    ...offers,
  ];
  invoices = invoices.map((i) => (i.id === input.invoiceId ? { ...i, status: "offered" } : i));
  emit();
};

// The atomic DvP: invoice title -> funder, cETH -> supplier, in one step.
export const fundOffer = (dealId: string, funder: Party): Settlement | null => {
  const offer = offers.find((o) => o.id === dealId);
  if (!offer) return null;
  const stl: Settlement = {
    id: `STL-${offer.invoiceId.replace("INV-", "")}`, invoiceId: offer.invoiceId, dealId,
    supplier: offer.supplier, funder, askAmount: offer.askAmount,
    settledAt: new Date().toISOString(),
    txId: `0x${Math.abs(hash(dealId + funder.id)).toString(16).padStart(8, "0")}…settled`,
  };
  settlements = [stl, ...settlements];
  invoices = invoices.map((i) => (i.id === offer.invoiceId ? { ...i, status: "funded", owner: funder } : i));
  offers = offers.filter((o) => o.id !== dealId);
  const hs = holdings[funder.id];
  if (hs && hs[0]) hs[0].amount -= offer.askAmount; // debit cETH
  emit();
  return stl;
};

// deterministic tiny hash (no Math.random, stable ids)
const hash = (s: string) => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return h; };
