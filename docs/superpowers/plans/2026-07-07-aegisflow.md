# AegisFlow Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build and locally deploy AegisFlow — a Canton Network invoice-factoring dApp with a CIP-0056 cETH-like token, atomic DvP settlement, CIP-0103 wallet signing, and three role-based dashboards — on the cn-quickstart (Splice LocalNet) substrate.

**Architecture:** cn-quickstart is vendored as the substrate; AegisFlow adds a Daml package (`aegisflow`), backend OpenAPI services, and a React frontend inside it. The Daml layer (token + 3 contracts) is the correctness backbone, verified by a Daml Script suite independent of the Docker stack. CIP-0103 handles external signing of value-moving DvP legs; Keycloak handles the app session.

**Tech Stack:** Daml 3.5.2 (DPM via Nix/direnv), Splice 0.6.5, Java 21 + Spring Boot, React 18 + Vite 6 + TypeScript 5.9, PostgreSQL + PQS, Keycloak, `@canton-network/dapp-sdk` 1.3.0.

## Global Constraints

- Daml SDK version: **3.5.2** exactly; Daml-LF target **2.1** (`build-options: [--target=2.1]`). Never install the Daml SDK manually — DPM via `direnv allow` provides the toolchain.
- Nix pin: **2.24.10** (`nix/version`). Node in dev shell: **20**.
- Token must implement the vendored `splice-api-token-*-v1` `Holding` interface (CIP-0056) — no bare balance fields.
- cETH `InstrumentId`: `{ admin = registry party, id = "cETH" }`; holdings `ensure amount > 0.0`; `signatory owner, admin`.
- Atomicity rule: both DvP legs MUST execute inside ONE choice body / ONE command. Two `submit`s are never atomic.
- Frontend MUST NOT use `@daml/react` / `@daml/ledger` / `@daml/types` (2.x-only). Talk to the backend OpenAPI; use `@canton-network/dapp-sdk` for wallet signing.
- Contract-first: change `quickstart/common/openapi.yaml` first, regenerate, then implement backend + frontend.
- Commit after every green step. Never mark a task done with failing tests.

---

## File Structure (decomposition)

```
Canton-Hackathon/                      # our repo (git)
├─ docs/superpowers/{specs,plans}/     # spec + this plan
├─ docs/canton-interfaces.md           # Phase-1 discovery cheat-sheet (exact signatures)
├─ docs/RUNBOOK.md                     # how to run/demo (Phase 5)
├─ README.md                           # top-level project readme (Phase 5)
└─ cn-quickstart/                       # vendored scaffold (.git removed)
   ├─ (flake.nix, nix/, .envrc, README.md — upstream)
   └─ quickstart/
      ├─ daml/
      │  ├─ aegisflow/                  # OUR Daml package
      │  │  ├─ daml.yaml
      │  │  └─ daml/AegisFlow/
      │  │     ├─ Token.daml            # cETH (Holding + factories)
      │  │     ├─ Invoice.daml          # InvoiceProposal + VerifiedInvoice
      │  │     ├─ Factoring.daml        # FactoringProposal
      │  │     └─ Settlement.daml       # EscrowSettlement (Tier-2, then Tier-1)
      │  └─ aegisflow-tests/            # OUR Daml Script tests
      │     ├─ daml.yaml
      │     └─ daml/AegisFlow/Tests/{Flow.daml, Negative.daml, Fixtures.daml}
      ├─ common/openapi.yaml            # + AegisFlow endpoints
      ├─ backend/.../service/AegisFlow*ApiImpl.java
      ├─ frontend/src/
      │  ├─ views/{SupplierView,FunderView,AuditorView}.tsx
      │  ├─ stores/{invoiceStore,proposalStore,walletStore}.ts
      │  ├─ components/wallet/CantonWallet.ts   # CIP-0103 wrapper
      │  └─ theme/                      # design system (frontend-design skill)
      └─ compose / splice-onboarding    # + volume-mount aegisflow DAR
```

---

## Phase 1 — Substrate & Interface Discovery

*Infrastructure + discovery. Verified by "the stack runs" and "the cheat-sheet exists", not by TDD.*

### Task 1.1: Install Nix + direnv, vendor cn-quickstart

**Files:**
- Create: `cn-quickstart/` (git clone, then `rm -rf cn-quickstart/.git`)
- Modify: `.gitignore` (already covers build artifacts)

- [ ] **Step 1: Install Nix (multi-user) and direnv**
```bash
sh <(curl -L https://nixos.org/nix/install) --daemon --yes || sh <(curl -L https://releases.nixos.org/nix/nix-2.24.10/install) --daemon --yes
# enable flakes
mkdir -p ~/.config/nix && printf 'experimental-features = nix-command flakes\n' >> ~/.config/nix/nix.conf
# direnv
command -v direnv >/dev/null || nix profile install nixpkgs#direnv || sudo apt-get install -y direnv
```
Expected: `nix --version` prints 2.24.x; `direnv version` prints a version.

- [ ] **Step 2: Clone and vendor cn-quickstart**
```bash
cd /home/mdlog/Project-MDlabs/Canton-Hackathon
git clone https://github.com/digital-asset/cn-quickstart.git
rm -rf cn-quickstart/.git
ls cn-quickstart/quickstart/daml/licensing/daml.yaml && echo "OK scaffold present"
```
Expected: prints `OK scaffold present`.

- [ ] **Step 3: Hook direnv (allow the flake dev shell)**
```bash
cd /home/mdlog/Project-MDlabs/Canton-Hackathon/cn-quickstart
eval "$(direnv hook bash)"; direnv allow
```
Expected: Nix fetches DPM 3.5.2 (damlc, daml-script, canton, codegen). This is a long download. Verify with `which damlc || nix develop -c damlc version` → shows 3.5.2.

- [ ] **Step 4: Commit the vendored scaffold**
```bash
cd /home/mdlog/Project-MDlabs/Canton-Hackathon
git add -A && git commit -m "chore: vendor cn-quickstart substrate (Splice LocalNet, Daml 3.5.2)"
```

**Fallback (record, do not hide):** If Nix install or DPM fetch is blocked in this environment, `log()` it, continue with a container-based `damlc` (run the Daml build inside the same Temurin/DPM image the scaffold uses) so Phase 2 Daml compilation + `daml test` still proceed. The Docker stack (`make start`) is the only part that then remains machine-dependent; note it in the RUNBOOK.

### Task 1.2: Bring up LocalNet

**Files:** none (runtime only)

- [ ] **Step 1: docker login + configure setup**
```bash
docker login   # user provides credentials if prompted
cd cn-quickstart/quickstart
make setup      # choose: OAuth2 = yes; observability = NO (save RAM); accept defaults
```
- [ ] **Step 2: Build + start**
```bash
make build      # build-frontend + build-backend + build-daml + build-docker-images
make start
```
Expected: services healthy. Verify sample app at `http://app-provider.localhost:3000` (add `/etc/hosts` entries for `*.localhost` if a subdomain fails to resolve).
- [ ] **Step 3: Smoke-check the ledger** via `make canton-console` (list parties) and Swagger at `:9090`.
- [ ] **Step 4:** No commit (runtime state). Capture any config deltas from `make setup` into `docs/RUNBOOK.md` (created in Phase 5; append notes to a scratch file now).

### Task 1.3: Interface Discovery — produce `docs/canton-interfaces.md`

**Files:**
- Create: `docs/canton-interfaces.md`

**Interfaces:**
- Produces: exact, copy-pasteable signatures that Phase 2 depends on — `Holding` / `HoldingView` / `InstrumentId` / `Lock`; `Transfer`, `TransferInstruction`, `TransferFactory` (+ `TransferFactory_Transfer` args/result); `Allocation`, `AllocationSpecification`, `SettlementInfo`, `TransferLeg`, `AllocationFactory`, `Allocation_ExecuteTransfer` (controllers, args); `AllocationRequest`; `ExtraArgs`, `Metadata`, `emptyMetadata`; and the full `TestTokenV1.daml` + `TradingApp.daml` reference bodies.

- [ ] **Step 1: Locate the interface sources.** Inspect the vendored DARs' Daml or fetch the matching source:
```bash
ls cn-quickstart/quickstart/daml/dars/ | grep splice-api-token
# read interface source from the Splice repo at the SAME versions the DARs pin:
#   token-standard/splice-api-token-holding-v1/daml/Splice/Api/Token/HoldingV1.daml
#   .../transfer-instruction-v1/... /allocation-v1/... /allocation-instruction-v1/... /metadata-v1/...
#   token-standard/examples/splice-test-token-v1/.../TestTokenV1.daml
#   token-standard/examples/splice-token-test-trading-app/.../TradingApp.daml
```
- [ ] **Step 2: Write `docs/canton-interfaces.md`** with the exact `interface`/`data`/`choice` declarations (fields, types, controllers, return types) and the two reference bodies verbatim, each with its source path/URL.
- [ ] **Step 3: Verify** the vendored `licensing` package's `daml.yaml` `data-dependencies` list to confirm which DAR filenames/versions to depend on.
- [ ] **Step 4: Commit**
```bash
git add docs/canton-interfaces.md && git commit -m "docs: exact CIP-0056 token-standard interface cheat-sheet"
```

---

## Phase 2 — Daml Domain Model (TDD via Daml Script)

*Every task: write the Daml, write/extend the Script test, run `daml test` (or `make test-daml`), commit. `daml test` runs without the Docker stack.*

### Task 2.1: Package skeleton + test harness

**Files:**
- Create: `cn-quickstart/quickstart/daml/aegisflow/daml.yaml`
- Create: `cn-quickstart/quickstart/daml/aegisflow/daml/AegisFlow/Token.daml` (stub)
- Create: `cn-quickstart/quickstart/daml/aegisflow-tests/daml.yaml`
- Create: `cn-quickstart/quickstart/daml/aegisflow-tests/daml/AegisFlow/Tests/Fixtures.daml`

**Interfaces:**
- Produces: `aegisflow` package name/version `1.0.0`; `Fixtures.setupParties : Script Parties` returning `Parties { registry, issuer, verifier, funder, operator, funder2 }`.

- [ ] **Step 1:** Write `aegisflow/daml.yaml` (`sdk-version: 3.5.2`, `--target=2.1`, `data-dependencies` = the token-standard DARs confirmed in Task 1.3, relative to `../dars/`; add `splice-token-standard-utils`).
- [ ] **Step 2:** Write a trivial `Token.daml` (`module AegisFlow.Token where` + a `nop = ()`), and `aegisflow-tests/daml.yaml` data-depending on `../aegisflow/.daml/dist/aegisflow-1.0.0.dar` + `daml-script`.
- [ ] **Step 3:** Write `Fixtures.daml` with `setupParties` allocating the six parties.
- [ ] **Step 4: Build + run empty test**
```bash
cd cn-quickstart/quickstart && make build-daml
nix develop ../.. -c daml test --files daml/aegisflow-tests/daml/AegisFlow/Tests/Fixtures.daml || (cd daml/aegisflow-tests && daml test)
```
Expected: compiles, 0 failures.
- [ ] **Step 5: Commit** `feat(daml): aegisflow package skeleton + party fixtures`.

### Task 2.2: cETH token (CIP-0056 Holding + mint)

**Files:**
- Modify: `.../aegisflow/daml/AegisFlow/Token.daml`
- Test: `.../aegisflow-tests/daml/AegisFlow/Tests/Fixtures.daml` (add `mintCeth`)

**Interfaces:**
- Produces: `template Ceth with owner, registry : Party; amount : Decimal` implementing `Holding` (viewtype `HoldingView` with `instrumentId = InstrumentId registry "cETH"`); `signatory owner, registry`; `ensure amount > 0.0`. A mint entry point (`Registry` template with a `Registry_Mint` choice controlled by `registry`, returning `ContractId Ceth`). Test helper `mintCeth : Party -> Party -> Decimal -> Script (ContractId Ceth)`.

- [ ] **Step 1: Write failing test** in `Fixtures.daml`: `mintCeth registry owner amt` mints and asserts the `HoldingView.amount == amt` and `owner`. Add a `test_mint` script.
- [ ] **Step 2: Run → fails** (`Ceth` undefined). `daml test`.
- [ ] **Step 3: Implement** `Ceth` + `Registry`/`Registry_Mint` in `Token.daml` using exact `Holding`/`HoldingView`/`InstrumentId` signatures from `docs/canton-interfaces.md`; thread `ExtraArgs`/`emptyMetadata` where the interface requires.
- [ ] **Step 4: Run → passes.**
- [ ] **Step 5: Commit** `feat(daml): CIP-0056 cETH token with registry mint`.

### Task 2.3: Transfer + Allocation for cETH

**Files:**
- Modify: `.../AegisFlow/Token.daml`
- Test: `.../Tests/Fixtures.daml`

**Interfaces:**
- Produces: cETH implementations of `TransferFactory_Transfer` (controller sender → `TransferInstruction`, receiver `TransferInstruction_Accept`) and `AllocationFactory_Allocate` (controller sender → `Allocation` locking a `Ceth`) + `Allocation_ExecuteTransfer` (controllers `[executor, sender, receiver]`), honoring deadlines `allocateBefore <= settleBefore`. Test helper `allocateCeth`.

- [ ] **Step 1:** Failing test: mint → allocate → `Allocation_ExecuteTransfer` moves cETH sender→receiver; assert balances; `submitMustFail` when executed after `settleBefore`.
- [ ] **Step 2: Run → fails.**
- [ ] **Step 3: Implement** the factory + allocation choices per the cheat-sheet reference (`TestTokenV1.daml` shape).
- [ ] **Step 4: Run → passes.**
- [ ] **Step 5: Commit** `feat(daml): cETH transfer + allocation (DvP leg)`.

### Task 2.4: InvoiceProposal → VerifiedInvoice (propose/accept)

**Files:**
- Create: `.../AegisFlow/Invoice.daml`
- Test: `.../Tests/Fixtures.daml` (add `verifyInvoice`)

**Interfaces:**
- Produces: `template InvoiceProposal with issuer, verifier : Party; invoiceId, debtorRef : Text; faceAmount : Decimal; dueDate : Time` (`signatory issuer`, `observer verifier`, choice `InvoiceProposal_Accept : ContractId VerifiedInvoice` controller `verifier`). `template VerifiedInvoice with issuer, verifier, owner : Party; invoiceId, debtorRef : Text; faceAmount : Decimal; dueDate : Time` (`signatory issuer, verifier`; `observer owner`; choice `VerifiedInvoice_Reassign : ContractId VerifiedInvoice` with `newOwner`, controller — see Task 2.6 delegation). Helper `verifyInvoice : Parties -> Text -> Decimal -> Script (ContractId VerifiedInvoice)`.

- [ ] **Step 1:** Failing test: issuer creates `InvoiceProposal`; `submitMustFail` if issuer tries to `Accept` (only verifier controls); verifier `Accept`s → `VerifiedInvoice` exists with `signatory issuer, verifier` and `owner == issuer`.
- [ ] **Step 2: Run → fails.**
- [ ] **Step 3: Implement** `Invoice.daml`.
- [ ] **Step 4: Run → passes.**
- [ ] **Step 5: Commit** `feat(daml): invoice propose/accept -> VerifiedInvoice`.

### Task 2.5: FactoringProposal (selective disclosure)

**Files:**
- Create: `.../AegisFlow/Factoring.daml`
- Test: `.../Tests/Flow.daml` (new)

**Interfaces:**
- Produces: `template FactoringProposal with issuer : Party; funders : [Party]; invoiceCid : ContractId VerifiedInvoice; faceAmount, askAmount : Decimal; expiresAt : Time` (`signatory issuer`, `observer funders`, choice `FactoringProposal_Accept with funder : Party` controller `funder` returning `ContractId EscrowSettlement`). Guard `funder \`elem\` funders`.

- [ ] **Step 1:** Failing test in `Flow.daml`: issuer offers to `[funder]` only; assert `funder2` (not invited) cannot see/accept (`submitMustFail` on accept by `funder2`); invited `funder` can accept.
- [ ] **Step 2: Run → fails.**
- [ ] **Step 3: Implement** `Factoring.daml`. (`FactoringProposal_Accept` body defined together with Task 2.6.)
- [ ] **Step 4: Run → passes.**
- [ ] **Step 5: Commit** `feat(daml): FactoringProposal with observer-based selective disclosure`.

### Task 2.6: EscrowSettlement — Tier-2 atomic DvP

**Files:**
- Create: `.../AegisFlow/Settlement.daml`
- Modify: `.../AegisFlow/Invoice.daml` (add `InvoiceTransferApproval` delegation), `.../AegisFlow/Factoring.daml` (wire accept → settlement)
- Test: `.../Tests/Flow.daml`

**Interfaces:**
- Produces: `template EscrowSettlement with operator, issuer, funder : Party; invoiceCid : ContractId VerifiedInvoice; cethAllocationCid : ContractId Allocation; askAmount : Decimal; expiresAt : Time` with `choice EscrowSettlement_Settle : (ContractId Ceth, ContractId VerifiedInvoice)` controller `operator` (authority pre-delegated). Delegation contracts: `InvoiceTransferApproval` (issuer pre-authorizes reassigning `owner` to funder) and the cETH `Allocation` (funder pre-authorizes the cETH leg).

- [ ] **Step 1:** Failing test (full happy path in `Flow.daml`): mint cETH to funder → verify invoice → issuer `FactoringProposal` to `[funder]` → funder accepts (allocates cETH + creates `EscrowSettlement`) → operator `EscrowSettlement_Settle` → assert **in one transaction**: funder now `owner` of `VerifiedInvoice` AND issuer holds `askAmount` cETH. Assert the invoice's old owner contract is archived (no double).
- [ ] **Step 2: Run → fails.**
- [ ] **Step 3: Implement** `Settlement.daml` with both `exercise` legs inside the single `EscrowSettlement_Settle` body; add the two delegation contracts; wire `FactoringProposal_Accept` to build the settlement.
- [ ] **Step 4: Run → passes.**
- [ ] **Step 5: Commit** `feat(daml): EscrowSettlement atomic DvP (Tier-2 composed exercise)`.

### Task 2.7: Negative + edge tests, full suite green

**Files:**
- Create: `.../Tests/Negative.daml`

- [ ] **Step 1:** Tests: settle after `expiresAt` fails; uninvited funder fails; underfunded allocation (amount < askAmount) fails; double-settle fails (settlement archived); non-operator cannot settle.
- [ ] **Step 2: Run whole suite** `make test-daml` → all green.
- [ ] **Step 3: Commit** `test(daml): negative + edge cases for factoring flow`.

### Task 2.8 (optional, time-permitting): Tier-1 AllocationRequest interoperability

- [ ] Make `EscrowSettlement` implement the CIP-0056 `AllocationRequest` interface (mirror `TradingApp`'s `OTCTrade`), keep the cETH leg as a real `Allocation`. Test parity with Tier-2. Commit `feat(daml): Tier-1 AllocationRequest DvP (interoperable)`.

---

## Phase 3 — Wire DAR into LocalNet + Backend API

### Task 3.1: Auto-upload the aegisflow DAR

**Files:**
- Modify: `cn-quickstart/quickstart/compose.yaml` (or the `splice-onboarding` module compose) — add a volume mount `./daml/aegisflow/.daml/dist/aegisflow-1.0.0.dar:/canton/dars/aegisflow-1.0.0.dar`

- [ ] **Step 1:** Add the volume mount mirroring the licensing DAR entry.
- [ ] **Step 2:** `make build-daml && make restart` (or `make stop && make start`).
- [ ] **Step 3: Verify** via `make canton-console`: the `aegisflow` package id is listed among uploaded packages.
- [ ] **Step 4: Commit** `feat(infra): auto-upload aegisflow DAR via splice-onboarding`.

### Task 3.2: OpenAPI contract for AegisFlow

**Files:**
- Modify: `cn-quickstart/quickstart/common/openapi.yaml`

**Interfaces:**
- Produces: endpoints + schemas: `GET /aegisflow/invoices`, `POST /aegisflow/invoices`, `POST /aegisflow/invoices/{id}/verify`, `GET /aegisflow/proposals`, `POST /aegisflow/proposals`, `POST /aegisflow/proposals/{id}/accept`, `POST /aegisflow/settlements/{id}/prepare` (returns a prepared tx for CIP-0103), `GET /aegisflow/holdings`, `POST /aegisflow/admin/mint`, `GET /aegisflow/audit/invoices/{id}/history`. Schemas: `Invoice`, `Proposal`, `Holding`, `PreparedTx`.

- [ ] **Step 1:** Add paths + component schemas.
- [ ] **Step 2:** `cd frontend && npm run gen:openapi` → regenerates `src/openapi.d.ts` without error.
- [ ] **Step 3: Commit** `feat(api): AegisFlow OpenAPI contract`.

### Task 3.3: Backend read services (PQS)

**Files:**
- Create: `backend/.../service/AegisFlowQueryApiImpl.java`
- Test: `backend/.../service/AegisFlowQueryApiImplTest.java`

**Interfaces:**
- Consumes: PQS/`DamlRepository` pattern from `LicenseApiImpl`.
- Produces: implementations for the `GET` endpoints, mapping PQS rows → OpenAPI DTOs; role-filtered (a Funder only sees proposals they observe).

- [ ] **Step 1:** Failing unit test: given fake PQS rows, `listProposalsForParty(funder)` returns only proposals whose `funders` contains the party.
- [ ] **Step 2: Run → fails.**
- [ ] **Step 3:** Implement, following `Pqs.java`/`DamlRepository` usage.
- [ ] **Step 4: Run → passes;** `make restart-backend`; hit endpoint via Swagger.
- [ ] **Step 5: Commit** `feat(backend): AegisFlow read services via PQS`.

### Task 3.4: Backend write services (gRPC Ledger API)

**Files:**
- Create: `backend/.../service/AegisFlowCommandApiImpl.java`
- Test: `backend/.../service/AegisFlowCommandApiImplTest.java`

**Interfaces:**
- Consumes: `LedgerApi.java` command-submission pattern (client-generated `commandId`).
- Produces: create-invoice, verify, create-proposal, accept, admin-mint handlers; `prepare` returns an interactive-submission payload (for CIP-0103) rather than submitting.

- [ ] **Step 1:** Failing test: `createInvoice` builds the correct `InvoiceProposal` create command (assert template id + args) using a mock ledger client.
- [ ] **Step 2: Run → fails.**
- [ ] **Step 3:** Implement using generated Java codegen for the `aegisflow` package (`make build` runs `codegen-java`).
- [ ] **Step 4: Run → passes;** `make restart-backend`; create an invoice via Swagger and confirm via canton-console.
- [ ] **Step 5: Commit** `feat(backend): AegisFlow write services via Ledger API`.

---

## Phase 4 — Frontend (3 dashboards + CIP-0103)

*Use the frontend-design skill for the visual system before building views. Component tests with the scaffold's tooling; manual browser verification per view.*

### Task 4.1: Design system + app shell

**Files:**
- Create: `frontend/src/theme/` (tokens, global CSS), `frontend/src/components/Shell.tsx`, role router
- Modify: `frontend/src/App.tsx`, `main.tsx`

- [ ] **Step 1:** Invoke frontend-design skill; establish an institutional fintech visual language (color, type, spacing, elevation) — not raw Bootstrap.
- [ ] **Step 2:** Build the app shell + role-based route guard branching on `AuthenticatedUser.roles`/`party`.
- [ ] **Step 3: Verify** in browser (login → shell renders per role). `make start-vite-dev`.
- [ ] **Step 4: Commit** `feat(fe): design system + role-based app shell`.

### Task 4.2: Data stores (OpenAPI client)

**Files:**
- Create: `frontend/src/stores/{invoiceStore,proposalStore,holdingStore}.ts`

**Interfaces:**
- Consumes: generated OpenAPI client (`openapi-client-axios`).
- Produces: context stores exposing typed `list/create/verify/accept/mint` actions, matching scaffold `*Store` conventions.

- [ ] **Step 1:** Failing test (vitest): store `create` calls the client with mapped payload.
- [ ] **Step 2: Run → fails; Step 3:** implement; **Step 4: passes.**
- [ ] **Step 5: Commit** `feat(fe): AegisFlow data stores over OpenAPI`.

### Task 4.3: CIP-0103 wallet wrapper

**Files:**
- Create: `frontend/src/components/wallet/CantonWallet.ts`, `frontend/src/stores/walletStore.ts`
- Modify: `frontend/package.json` (add `@canton-network/dapp-sdk` ^1.3.0)

**Interfaces:**
- Produces: `connect()`, `getPrimaryAccount()`, `signAndSubmit(prepared)` wrapping `prepareExecute` with an `onTxChanged` state machine (`pending→signed→executed/failed`, keyed by `commandId`). Fallback adapter posting to the backend `prepare`/interactive-submission endpoints when no native `window.canton` wallet is present.

- [ ] **Step 1:** Failing test: `signAndSubmit` transitions state to `executed` on a mocked `txChanged` event.
- [ ] **Step 2: fails; Step 3:** implement wrapper + fallback; **Step 4: passes.**
- [ ] **Step 5: Commit** `feat(fe): CIP-0103 wallet wrapper + tx state machine`.

### Task 4.4: Supplier dashboard

**Files:** Create `frontend/src/views/SupplierView.tsx`
- [ ] Build: create-invoice form; status table (Draft/Approved/Funded); realized-cETH portfolio. Wire to stores. Verify in browser (create an invoice end-to-end). Commit `feat(fe): supplier dashboard`.

### Task 4.5: Funder console

**Files:** Create `frontend/src/views/FunderView.tsx`
- [ ] Build: private order book (only disclosed proposals); "Fund with cETH" → discount calc → `walletStore.signAndSubmit` for the DvP. Verify: fund a proposal, observe settlement. Commit `feat(fe): funder console with CIP-0103 funding`.

### Task 4.6: Buyer/Auditor portal

**Files:** Create `frontend/src/views/AuditorView.tsx`
- [ ] Build: read-only verify-pending list + chain-of-custody history (from `/audit`). Verify in browser. Commit `feat(fe): buyer/auditor read-only portal`.

---

## Phase 5 — End-to-End Demo, Deploy, Docs

### Task 5.1: Seed + demo script

**Files:** Create `cn-quickstart/quickstart/daml/aegisflow-tests/daml/AegisFlow/Tests/Demo.daml` (or a backend seed endpoint) and `scripts/demo.sh`
- [ ] Seed the $50k scenario (issuer, verifier, two funders, minted cETH). Provide a one-command demo. Commit `feat: seed + demo script`.

### Task 5.2: Playwright integration test

**Files:** Modify the scaffold's integration-test dir
- [ ] Automate: login as issuer → create $50k invoice → verifier approves → funder funds with cETH → assert settlement → auditor sees history. `make integration-test` green. Commit `test(e2e): factoring flow integration test`.

### Task 5.3: RUNBOOK + README + packaging

**Files:** Create `docs/RUNBOOK.md`, `README.md`
- [ ] **Step 1:** RUNBOOK: exact prereqs, `make` sequence, ports, demo steps, teardown, and the "push to real Canton" checklist (config + credentials to change; real cETH swap-in point).
- [ ] **Step 2:** README: what AegisFlow is, architecture diagram, how it satisfies CIP-0056 + CIP-0103, screenshots/GIF.
- [ ] **Step 3:** Verify a cold-start from RUNBOOK works (or document exactly where machine-specific entitlements are needed).
- [ ] **Step 4: Commit** `docs: runbook + readme + deploy checklist`.

### Task 5.4: Final verification pass

- [ ] Run the `verify` skill / full flow end-to-end; confirm: `make test-daml` green, integration test green, all three dashboards driven in a browser, atomic settlement observed on-ledger. Fix anything red. Commit.

---

## Self-Review

**Spec coverage:** PRD/spec §4.1 cETH→Task 2.2/2.3; §4.2 invoice→2.4; §4.3 factoring→2.5; §4.4 DvP→2.6 (+2.8 Tier-1); §5 backend→3.2–3.4; §6 dashboards→4.4–4.6; §6.1 CIP-0103→4.3+4.5; §2 toolchain/§7 build→Phase 1; §1 demo/DoD→Phase 5. Selective disclosure, atomicity, negative cases all have tasks. ✓

**Placeholder scan:** No "TBD/handle edge cases". Illustrative Daml in the spec is superseded by exact signatures produced in Task 1.3 (a real dependency). Task 2.8 is explicitly optional. ✓

**Type consistency:** `Ceth`, `Registry_Mint`, `InvoiceProposal_Accept`, `VerifiedInvoice_Reassign`, `FactoringProposal_Accept`, `EscrowSettlement_Settle`, `Parties{registry,issuer,verifier,funder,funder2,operator}` used consistently across tasks. Frontend `walletStore.signAndSubmit` referenced in 4.3 (produces) and 4.5 (consumes). ✓
