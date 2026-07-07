# AegisFlow — Design Specification

> **Status:** Approved (2026-07-07). CIP-0103 wallet signing is **core scope**, not optional.
> **Substrate:** Canton Network cn-quickstart (Splice LocalNet, fully local, Daml 3.5.2).
> **One-line:** A privacy-preserving invoice-factoring dApp where a real-world invoice is tokenized, offered to a private set of funders, and settled atomically against a CIP-0056 cETH-like token (Delivery-versus-Payment).

Ringkasan (ID): AegisFlow adalah dApp anjak-piutang (invoice factoring) di Canton Network. Faktur dunia-nyata ditokenisasi menjadi `VerifiedInvoice`, ditawarkan privat ke funder terpilih (`FactoringProposal`), lalu diselesaikan atomik (invoice ⇄ cETH) via `EscrowSettlement`. Semua berjalan lokal di atas cn-quickstart.

---

## 1. Goals & Non-Goals

### 1.1 Goals (Definition of Done)
1. A working **end-to-end local demo**: create a $50,000 invoice → buyer/verifier approves → a chosen funder funds it with cETH → **atomic DvP settlement** (invoice ownership + cETH move in ONE transaction) → auditor can read the history.
2. Three Daml contracts modeled idiomatically: `VerifiedInvoice` (propose/accept), `FactoringProposal` (selective disclosure), `EscrowSettlement` (atomic DvP).
3. A **CIP-0056-compliant** cETH-like token (implements the `splice-api-token-*-v1` `Holding` interface — not a bare balance field).
4. **CIP-0103** wallet integration for the value-moving DvP legs (external signing via `window.canton` / `@canton-network/dapp-sdk`).
5. A **Daml Script test suite** that proves the whole business-logic flow independently of the heavy Docker stack (atomic swap succeeds; expired/underfunded cases `submitMustFail`).
6. Three **role-based dashboards** (Supplier / Funder / Buyer-Auditor) in a polished, institutional-grade React UI.
7. Full **README/runbook**, packaged so it can be pushed to real Canton later with only config + credentials.

### 1.2 Non-Goals (this iteration)
- Deploying to real Canton MainNet/DevNet or moving *real* cETH (needs external onboarding + a funded wallet; out of session scope).
- Production custody, KYC/AML, or real bank-rail payoff at maturity (modeled as a simple on-ledger transfer, not integrated with fiat rails).
- Multi-currency / partial-fill order books, secondary trading of funded invoices.
- Full off-ledger "choice context" registry HTTP API (stubbed for the hackathon; noted as productionization work).

---

## 2. Confirmed Toolchain & Environment (ground truth)

Sourced from cn-quickstart `main` repo files (adversarially verified), NOT from the older build/3.4 docs.

| Component | Version / Fact |
|---|---|
| Daml runtime / LF | **3.5.2** / Daml-LF 2.1 (`build-options: [--target=2.1]`) |
| Toolchain delivery | **DPM 3.5.2 via Nix + direnv** — the old `daml` assistant is removed; do **NOT** install the Daml SDK manually |
| Splice | 0.6.5 (LocalNet, fully local — no DevNet credentials, only `docker login`) |
| Backend | Java 21 (Temurin, runs inside Docker), Spring Boot, Gradle Kotlin DSL, pkg `com.digitalasset.quickstart` |
| Frontend | React 18.3.1, Vite 6.4.2, TypeScript 5.9.3, react-router-dom 6.30.4, axios 1.16.1, openapi-client-axios 7.9.0 |
| Read model | PostgreSQL + PQS (scribe 3.5.2) |
| Auth | Keycloak (OAuth2) — Authorization Code (browser↔backend), Client Credentials (backend↔participant) |
| Host prereqs | Docker Engine (~8 GB RAM to Docker recommended), `curl`, `direnv`, **Nix 2.24.10** (repo pin in `nix/version`), Docker Hub account |
| Node (dev shell) | Node **20** (Nix dev shell), not 22 |
| Token interface DARs | **Already vendored** in `quickstart/daml/dars/` (`splice-api-token-*-v1`) — no need to build from Splice repo |
| CIP-0103 | **Active** (approved 2026-01-29); SDK `@canton-network/dapp-sdk` v1.3.0 |

**Do NOT use** `@daml/react` / `@daml/ledger` / `@daml/types` — they are Canton 2.x-only and not ported to 3.x. Frontend talks to the backend's OpenAPI instead.

### Ports (LocalNet)
App-user UI `*.localhost:2000`; app-provider UI + frontend `*.localhost:3000`; SV/Scan `*.localhost:4000`; Vite dev `app-provider.localhost:5173`; Keycloak `keycloak.localhost:8082`; backend `8080`; Swagger `9090`. Canton API suffix scheme (901 Ledger / 902 Admin / 903 Validator-Admin / 975 JSON): provider `3901/3902/3903`, user `2901/…`, SV `4901/…`.

---

## 3. Architecture

```
Browser (React 18 + Vite + TS)
  ├─ Supplier / Funder / Buyer-Auditor dashboards  (role-branch on AuthenticatedUser.roles + .party)
  ├─ App session: Keycloak OAuth2  (session cookie; browser never holds a Daml JWT)
  └─ CIP-0103 wallet (window.canton / @canton-network/dapp-sdk)  ── prepareExecute ──► DvP legs
        │ OpenAPI (openapi-client-axios)
        ▼
Spring Boot backend (Java 21)
  ├─ reads  ← PQS (Postgres read model)
  └─ writes → gRPC Ledger API (commandId client-generated)
        ▼
Canton participant nodes (app-provider = registry/issuer side, app-user = funder side)
  + Super Validator + Global Synchronizer + PostgreSQL + PQS + nginx   (all local, Docker Compose)
```

**Two write paths, chosen per action (both in scope):**
- **Backend-mediated** (Keycloak session) — for reads, invoice verification, admin, and non-value-moving writes.
- **Wallet-signed CIP-0103** — for the value-moving DvP legs (allocation + settlement) the user must authorize with their own key via `prepareExecute`, tracked by an `onTxChanged` state machine.

### 3.1 Where AegisFlow code lives (inside the scaffold, following its conventions)
| Concern | Location |
|---|---|
| Daml package | `quickstart/daml/aegisflow/` (mirrors `licensing/`), `sdk-version: 3.5.2` |
| Daml tests | `quickstart/daml/aegisflow-tests/` (mirrors `licensing-tests/`) |
| API contract | extend `quickstart/common/openapi.yaml` |
| Backend services | `quickstart/backend/src/main/java/com/digitalasset/quickstart/service/AegisFlow*ApiImpl.java` |
| Frontend | `quickstart/frontend/src/` (views + context stores) |
| DAR auto-upload | volume-mount built DAR into `splice-onboarding` → `/canton/dars/` |

---

## 4. Daml Domain Model (core IP)

**Foundational authorization rule (Daml 3.5):** a create/exercise sub-action is authorized only if its required authorizers are a subset of the enclosing transaction's authorizers. Signatories authorize creation; observers get read visibility but **zero** authority; a choice controller contributes authority for the duration of the choice body. This is why propose/accept works and why cross-party atomic settlement needs pre-delegated authority.

### 4.1 cETH token — CIP-0056 (`splice-api-token-*-v1`)
Model on the reference `TestTokenV1.daml` (cleanest minimal compliant registry).

- **UTXO model:** one active contract per holding, implementing the `Holding` interface. `HoldingView { owner, instrumentId: InstrumentId{admin,id}, amount: Decimal, lock, meta }`. `id = "cETH"`, `admin` = registry party. `ensure amount > 0.0`.
- **Two-party signatory:** every holding is `signatory owner, admin` (registry co-authorizes every state change).
- **`Holding` has no transfer/mint choice** (only implicit Archive); ownership moves through factory interfaces only.
- **Minting:** registry (`admin`, a signatory) `create`s a holding — this is our cETH mint analog.
- **Transfers (two-step):** `TransferFactory_Transfer` (controller `sender`) → `TransferInstruction`; receiver `TransferInstruction_Accept`.
- **Allocations (for DvP):** `AllocationFactory_Allocate` (controller `sender`) locks a holding into an `Allocation`; `Allocation_ExecuteTransfer` controllers `[executor, sender, receiver]`; enforce `allocateBefore <= settleBefore`, fail after `settleBefore`.
- **Thread `ExtraArgs {context, meta}`** through every standard choice for interface compliance (may ignore off-ledger context lookup locally; use `emptyMetadata`).

`daml.yaml` data-depends on the vendored interface DARs: `splice-api-token-metadata-v1`, `-holding-v1`, `-transfer-instruction-v1`, `-allocation-v1`, `-allocation-instruction-v1`, `-allocation-request-v1`, plus `splice-token-standard-utils`.

### 4.2 `InvoiceProposal` → `VerifiedInvoice` (propose/accept)
```daml
template InvoiceProposal with
    issuer, verifier : Party
    invoiceId, debtorRef : Text
    faceAmount : Decimal
    dueDate : Time
  where
    signatory issuer
    observer verifier
    choice InvoiceProposal_Accept : ContractId VerifiedInvoice
      controller verifier
      do create VerifiedInvoice with issuer; verifier; invoiceId; debtorRef; faceAmount; dueDate; owner = issuer

template VerifiedInvoice with
    issuer, verifier, owner : Party        -- owner starts = issuer, transfers to funder on settlement
    invoiceId, debtorRef : Text
    faceAmount : Decimal
    dueDate : Time
  where
    signatory issuer, verifier             -- both authorities present only inside Accept
    observer owner
    -- choice for controlled ownership reassignment used by settlement (see 4.4)
```
If 3+ signers are ever needed (issuer + debtor + auditor), use the Multiple-Party-Agreement pattern (`Pending` wrapper with `alreadySigned`/`toSign`, per-party `Sign`, then `Finalize`).

### 4.3 `FactoringProposal` (selective disclosure)
On-ledger, idiomatic: the chosen funders are `observer`s — visible only to them, not public.
```daml
template FactoringProposal with
    issuer : Party
    funders : [Party]                       -- chosen private subset
    invoiceCid : ContractId VerifiedInvoice
    faceAmount, askAmount : Decimal          -- askAmount = discounted price in cETH
    expiresAt : Time
  where
    signatory issuer
    observer funders
    choice FactoringProposal_Accept : ContractId EscrowSettlement
      with funder : Party
      controller funder
      do assertMsg "funder must be invited" (funder `elem` funders)
         -- create the settlement scaffold (4.4)
```
(Fallback if a non-observer must validate a proposal: Explicit Contract Disclosure via `created_event_blob` — read-only, single-command. Not needed for the core flow.)

### 4.4 `EscrowSettlement` (atomic DvP) — **two tiers**
**Tier 2 (build first — self-contained, fastest to a working demo).** Compose both transfers in ONE choice body so they commit atomically; each party pre-delegates authority via an approval/allocation contract:
```daml
choice EscrowSettlement_Settle : (ContractId Holding, ContractId VerifiedInvoice)
  controller operator                       -- authority comes from pre-signed approvals/allocations
  do now <- getTime
     assertMsg "not expired" (now < expiresAt)
     newHolding <- exercise cethAllocationCid Allocation_ExecuteTransfer with ...   -- cETH: funder → issuer
     newInvoice <- exercise invoiceApprovalCid Invoice_Reassign with newOwner = funder
     pure (newHolding, newInvoice)
```
Atomicity is per-transaction: both `exercise` calls in ONE choice body (ONE command). Two separate `submit`s are NOT atomic.

**Tier 1 (interoperability story — add if time allows).** Make `EscrowSettlement` implement the CIP-0056 `AllocationRequest` interface (mirror `OTCTrade`/`TradingApp`); the cETH leg uses a real `Allocation`, and the venue exercises `Allocation_ExecuteTransfer` on every leg in one transaction.

### 4.5 Test suite (Daml Script, `make test-daml`)
`allocateParty` issuer/verifier/funder/operator/registry → mint cETH to funder → verify an invoice → create + accept a `FactoringProposal` → run `EscrowSettlement_Settle` → assert the atomic swap (funder owns invoice, issuer holds cETH) and `submitMustFail` on: expired proposal, uninvited funder, underfunded allocation, double-settle.

---

## 5. Backend & API (contract-first)

Extend `quickstart/common/openapi.yaml` with AegisFlow endpoints, regenerate the typed client (`gen:openapi`), implement matching `*ApiImpl` in `backend/.../service/`. Reads via PQS; writes via gRPC Ledger API with a client-generated `commandId`. Endpoints (indicative):
- `GET /invoices` (mine, by role) · `POST /invoices` (create proposal) · `POST /invoices/{id}/verify`
- `GET /proposals` (only those disclosed to me) · `POST /proposals` · `POST /proposals/{id}/prepare-settlement` (returns a prepared tx for CIP-0103 signing)
- `GET /holdings` (my cETH) · `POST /admin/mint-ceth` (demo faucet)
- `GET /audit/invoices/{id}/history` (observer)

Auth: server-side OAuth2 session (Spring Security + Keycloak); browser holds only a session cookie + CSRF token.

---

## 6. Frontend — 3 role dashboards

React 18 + Vite + TS. Branch on `AuthenticatedUser { name, party, roles[], isAdmin, walletUrl }`. UI polished via the **frontend-design** skill (institutional/fintech tone), not raw Bootstrap. State via React Context stores (match scaffold convention). Data via generated OpenAPI client.

- **Supplier (Issuer Dashboard):** "Create Invoice" form; status table (Draft / Approved / Funded); portfolio of realized cETH.
- **Funder (Funder Console):** private order book (only proposals disclosed to this party); single "Fund with cETH" action → computes discount ratio → triggers the CIP-0103-signed settlement.
- **Buyer/Auditor (Observer Portal):** read-only; verify pending invoices; view chain-of-custody history without exposing strategy.

### 6.1 CIP-0103 wallet integration (core)
`@canton-network/dapp-sdk` v1.3.0 (JSON-RPC 2.0 provider `window.canton`, "EIP-1193 for Canton"). "Connect Wallet" flow via `connect()` (wallet-picker discovery) + `listAccounts()`. Value-moving DvP legs routed through `prepareExecute` (wraps Ledger JSON API v2 interactive-submission: `/prepare` → wallet signs hash → `/execute`, hashing scheme V2). **`prepareExecute` returns void/`{userUrl}`** — the result arrives via the `txChanged` event (`pending → signed → executed/failed`, keyed by `commandId`); the React state machine subscribes to `onTxChanged`. Keycloak remains for the app session (a separate axis from wallet/ledger auth).

Decoupling: target native CIP-0103 wallets via the official `@canton-network/dapp-sdk`. If no native wallet is available in the demo environment, provide a thin adapter over the backend interactive-submission endpoints so the DvP still demonstrates external-signing semantics.

---

## 7. Build & Verification Strategy (de-risked, phased)

1. **Bootstrap substrate** — install Nix (2.24.10) + direnv; clone cn-quickstart; `direnv allow`; `docker login`; `cd quickstart && make setup` (OAuth2 mode, observability OFF); `make build`; `make start`; confirm sample licensing app at `app-provider.localhost:3000`.
2. **cETH token + 3 contracts** — author `quickstart/daml/aegisflow/`; `make build-daml`.
3. **Daml Script tests** — `make test-daml` green ⇒ business logic proven **independent of Docker weight** (the key verification gate for the core IP).
4. **Wire DAR into LocalNet** — volume-mount into `splice-onboarding`; confirm upload via `make canton-console` / `make shell`.
5. **Backend API** — extend `openapi.yaml`, `gen:openapi`, implement `*ApiImpl`, `make restart-backend`.
6. **Frontend** — three dashboards + CIP-0103 wallet flow; `make start-vite-dev` for hot reload.
7. **End-to-end demo** — the $50k factoring flow; `make integration-test` (Playwright).

**Verification discipline:** every phase is verified by observing real behavior (compile, `make test-daml`, contract queries via canton-console, UI driven in a browser), not by assertion. The Daml layer is the correctness backbone and is verifiable even if the full Docker stack is too heavy to fully launch here.

---

## 8. Risks & Mitigations
1. **Enterprise image pulls / DPM fetch** may fail or require entitlement on this machine. → Core Daml (contracts + `daml test`) is verified independently via DPM; all code + a runbook is packaged for the user's machine.
2. **Resource weight** (~8 GB RAM, multi-GB disk). → Disable observability at `make setup`; bring services up in stages.
3. **Real build time is long** (image pulls, compilation). → Execute in stages, report at each milestone; never a silent single-shot run.
4. **CIP-0103 native wallet availability** in-environment. → Use official SDK against native wallets; fall back to a backend interactive-submission adapter that preserves external-signing semantics.

---

## 9. Open Questions / Uncertainties (verify before depending on)
1. Is `:7575` JSON Ledger API actually exposed in the quickstart stack (it uses gRPC 3901 + PQS)? Confirm in `compose.yaml` before any direct-to-JSON-API path. Moot if backend-mediated.
2. Does the scaffold ship a working CIP-0103 `dapp-sdk` integration OOTB? Evidence says no — budget time to add it (Phase 6).
3. v1 vs v2 token interfaces + `burn-mint-v1`: pick one consistent version set; inspect `burn-mint-v1` choices before using it instead of admin-`create`.
4. Exact `JsPrepareSubmissionRequest` shape in dapp-sdk 1.3.0 vs Canton 3.5.x `/v2/interactive-submission/prepare` — confirm against `splice-wallet-kernel` OpenRPC before wiring DvP signing.
5. Off-ledger "choice context" registry HTTP API — stubbed for hackathon; needed for a fully interoperable cETH.
6. Keycloak user → Daml party resolution is via backend tenant-registration (party supplied at registration), not derived from JWT `sub` — trace end-to-end if adding custom roles/parties.
7. `TestTokenV1` shortcut (offer/allocation contracts themselves implement `Holding`) is explicitly not production-safe — fine for hackathon, note on productionization.

**De-risking default:** start backend-mediated with a Tier-2 composed-exercise DvP and admin-`create` cETH minting (zero dependency on unknowns 1/4/5); layer CIP-0103 wallet signing on top once the core flow demos end-to-end.

---

## 10. Traceability to PRD
| PRD requirement | Where satisfied |
|---|---|
| Create / Tokenize RWA | §4.2 `InvoiceProposal` → `VerifiedInvoice` |
| Update status / financing offer + selective disclosure | §4.3 `FactoringProposal` (observer funders) |
| Transfer / atomic DvP with cETH | §4.4 `EscrowSettlement` + §4.1 cETH token |
| Audit / report (observer, read-only) | §4.2 observer + §6 Buyer/Auditor portal + `GET /audit/...` |
| Lightweight role-based SPA | §6 three dashboards |
| Builder Tools (cn-quickstart, canton-console, Daml Shell) | §2, §7 |
| Required Integration 1 — CIP-0103 | §3, §6.1 (core scope) |
| Required Integration 2 — CIP-0056 cETH | §4.1 |
| Pilot demo ($50k, A creates / B approves / C funds cETH) | §1.1, §7 step 7 |
