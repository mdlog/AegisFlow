<div align="center">

# 🛡️ AegisFlow

### Privacy-preserving invoice factoring on the Canton Network

**Real-world receivables → tokenized → funded → settled atomically in cETH.**

`Canton Network` · `Daml 3.5.2` · `CIP-0056 Token Standard` · `CIP-0103 Wallet API` · `React 18 + TypeScript`

</div>

---

## The problem

Invoice factoring — a supplier selling an unpaid invoice to a funder for early liquidity — is slow, paper-heavy, and prone to **double-financing fraud**. Moving it onto a public blockchain is a non-starter: it would leak commercially sensitive data (transaction volumes, discount rates, counterparties) to competitors.

**AegisFlow** runs the entire workflow on **Canton**, the only network with **sub-transaction, need-to-know privacy**. Deal terms are visible *only* to the parties involved, while settlement is a mathematically-guaranteed **atomic Delivery-versus-Payment** against a CIP-0056 token (cETH) — no counterparty risk, no double-spend.

## How it works — the lifecycle

```
 SUPPLIER            BUYER/VERIFIER          FUNDER                OPERATOR
    │                     │                    │                      │
    │ 1. create draft     │                    │                      │
    ├────────────────────►│ 2. co-sign         │                      │
    │   VerifiedInvoice ◄──┤  (RWA on-ledger)   │                      │
    │                                           │                      │
    │ 3. FactoringProposal  (disclosed only to chosen funders)        │
    ├──────────────────────────────────────────►│                     │
    │                                           │ 4. allocate cETH     │
    │                                           ├──────────► EscrowSettlement
    │                                                                  │
    │            5. ATOMIC DvP  (one indivisible transaction)         │
    │   cETH ──────────────────────────────────────────────────►      │
    │      ◄────────────────────────────────── invoice title          │
    │                                                       (operator executes)
```

## Smart contracts (Daml)

| Contract | Role | Pattern |
|---|---|---|
| **`Ceth`** | CIP-0056 cETH-like token | implements `Holding` + `Allocation` + `AllocationFactory` |
| **`InvoiceProposal → VerifiedInvoice`** | RWA tokenization | propose / accept (two-party signatory) |
| **`FactoringProposal`** | private financing offer | selective disclosure (observer = invited funders) |
| **`EscrowSettlement`** | atomic settlement | composed exercise: cETH allocation ⇄ invoice reassignment in one transaction |

All in [`cn-quickstart/quickstart/daml/aegisflow/`](cn-quickstart/quickstart/daml/aegisflow/), proven by a Daml Script suite in [`aegisflow-tests/`](cn-quickstart/quickstart/daml/aegisflow-tests/).

## What's built & verified

| Layer | Status | Evidence |
|---|---|---|
| CIP-0056 cETH token | ✅ compiles | `dpm build` |
| 3 app contracts (invoice / factoring / settlement) | ✅ compiles | `dpm build` |
| Daml Script test suite (happy path + 4 negatives) | ✅ **all green** | `dpm test` |
| Atomic DvP ($50k invoice ↔ 48k cETH) | ✅ proven | `testFactoringHappyPath` |
| Selective disclosure / expiry / underfunding / auth | ✅ proven | `Negative.daml` |
| Local deployment on real Canton node | ✅ runs | `dpm sandbox` (node up, DAR uploaded) |
| TypeScript ledger bindings | ✅ generated | `dpm codegen-js` |
| Frontend — 3 role dashboards + CIP-0103 wallet + DvP UX | ✅ builds & runs | `npm run build` + browser-verified |

See [`docs/RUNBOOK.md`](docs/RUNBOOK.md) to run each layer, and [`docs/superpowers/specs/`](docs/superpowers/specs/) for the full design.

## Required integrations (competition)

- **CIP-0056 (Canton Token Standard)** — cETH is a genuine token-standard implementation (`Holding`/`Allocation`/`AllocationFactory` interfaces from `splice-api-token-*-v1`), not a bare balance. The DvP funds via a real token-standard `Allocation`.
- **CIP-0103 (dApp / wallet API)** — the frontend routes the value-moving DvP leg through a CIP-0103 provider (`window.canton` / `@canton-network/dapp-sdk`) so the user's key signs the transaction; the app never holds the ledger token. See [`frontend/src/lib/wallet.ts`](frontend/src/lib/wallet.ts).

## Quickstart

```bash
# 1. Smart-contract test suite (the authoritative correctness proof)
./scripts/verify.sh

# 2. The frontend (3 role dashboards, atomic-DvP demo)
cd frontend && npm install && npm run dev      # http://localhost:5173

# 3. Full production stack (needs Docker Hub login + ~16 GB disk)
cd cn-quickstart/quickstart && make setup && make build && make start
```

## Repository layout

```
.
├─ cn-quickstart/            # vendored Canton builder substrate (Splice LocalNet)
│  └─ quickstart/daml/
│     ├─ aegisflow/          # ← our Daml package (token + 3 contracts)
│     └─ aegisflow-tests/    # ← our Daml Script test suite
├─ frontend/                 # ← our React/TS SPA (3 role dashboards + CIP-0103)
├─ scripts/verify.sh         # runs the Daml test suite
└─ docs/
   ├─ RUNBOOK.md             # run every layer + push-to-real-Canton checklist
   └─ superpowers/           # design spec + implementation plan
```

## Productionization notes

This MVP is deliberately scoped for the hackathon window. To go to production: mint cETH via the real bridge (not the demo faucet), wire the registry's off-ledger *choice-context* HTTP API for fully-interoperable allocations, front the DvP with real Keycloak-authenticated backend services (the cn-quickstart Spring Boot layer), and replace the frontend's mock `LedgerService` with the OpenAPI/JSON-API client. Every one of these is a drop-in swap — the contract logic and UI stay unchanged.

<div align="center"><sub>Built for the Canton Hackathon · atomic DvP, mathematically guaranteed.</sub></div>
