# AegisFlow — Production-Prep Design Specification

> **Status:** Approved (2026-07-08). Follow-on to `2026-07-07-aegisflow-design.md`.
> **Goal in one line:** Replace the mocked runtime with a **real local Canton ledger** integration so that the *only* remaining step to production is deploying the smart contract to a shared Canton network (Docker LocalNet / DevNet / MainNet).
> **Scope decision (confirmed with user):** Thin Node BFF architecture; build **Phase 0–2 in full**, **Phase 3 if time permits**. Live-network deployment is the one accepted, out-of-scope constraint.

Ringkasan (ID): Fase-1 (`2026-07-07`) menghasilkan kontrak DAML yang benar + teruji, tapi seluruh runtime aplikasi masih mock (frontend `mockLedger.ts`, wallet `MockCantonProvider`, tanpa backend/auth/persistensi). Spec ini menggantikan mock itu dengan integrasi ke **node Canton asli** yang dijalankan lewat `dpm sandbox` (JSON Ledger API v2), sehingga satu-satunya sisa untuk produksi adalah deploy ke jaringan Canton bersama.

---

## 1. Starting point (ground truth, verified 2026-07-08)

| Fact | Evidence |
|---|---|
| DAML core compiles & all 6 Daml Script tests pass | `dpm test` → exit 0 (`testFactoringHappyPath` + 4 negatives + `setupParties`) |
| Frontend builds clean | `npm run build` → 38 modules, 168 KB JS |
| Frontend runtime is **fully mocked** | `frontend/src/data/mockLedger.ts` (in-memory arrays), `frontend/src/lib/wallet.ts` (`MockCantonProvider`, `setTimeout` sign lifecycle; `getProvider()` never wires `window.canton`) |
| No backend, no auth, no persistence, no CORS layer | repo scan: no `server/`, no Keycloak wiring, roles switched client-side by `ME` record |
| `dpm sandbox` is a real Canton 3.5.6 participant | `dpm sandbox --help` → "Canton v3.5.6 … Run full Canton installation in a single process" |
| DARs already built | `aegisflow-1.0.0.dar`, `aegisflow-tests-1.0.0.dar` present under `.daml/dist/` |
| Host has ample RAM | `free -h` → 40 GB available (JVM Canton needs ~1–2 GB) |
| `@daml/react|ledger|types` are Canton 2.x-only — **do not use** | prior spec §2; JSON Ledger API v2 is consumed via raw HTTP |

**Correction to ship:** `docs/RUNBOOK.md` §3 shows `dpm sandbox --dar … --ledger-api-port … --json-api-port …`. The real `dpm sandbox` is Canton-config-driven (`-c <file>` / `-C key=value`), not those ad-hoc flags. RUNBOOK will be corrected as part of this work.

---

## 2. Goals & Non-Goals

### 2.1 Goals (Definition of Done)
1. A **real local Canton node** brought up reproducibly via a committed Canton config + bootstrap, with the AegisFlow DAR uploaded, all demo parties allocated, cETH minted, and the demo book seeded on-ledger.
2. The **exact business flow runs end-to-end against the live node** — `invoice → verify → offer → fund (with real cETH allocation + disclosed contracts) → atomic settle` — driven through the **JSON Ledger API v2**, asserting the atomic DvP outcome. This becomes the authoritative "real ledger" proof (superseding the in-memory-only claim).
3. A **thin Node BFF** that mints per-role dev JWTs, wraps JSON Ledger API v2, fetches disclosure blobs for the funding step, and exposes a clean HTTP surface shaped exactly like the frontend's existing `LedgerService`.
4. The **React SPA runs against the live ledger** via a real `ledgerApi.ts` client (same interface as the mock), selectable by `VITE_LEDGER=mock|live`. Per-party JWTs mean **authorization is enforced by the ledger**, not the client dropdown.
5. **Real error handling** end-to-end: ledger/API errors are caught, typed, and surfaced in the UI (no silent always-success).
6. **(If time permits — Phase 3)** The value-moving funding leg routed through the JSON Ledger API v2 **interactive `prepare → sign → execute`** flow, making external-signing real (the genuine CIP-0103 primitive) rather than a `setTimeout` simulation.
7. Updated **README/RUNBOOK** distinguishing real-vs-demo honestly, plus a one-command `scripts/verify-live.sh` that boots the node, seeds it, and runs the end-to-end proof.

### 2.2 Non-Goals (accepted constraints)
- **Deploying to a shared Canton network** (Docker LocalNet, DevNet, MainNet) — needs Docker + Hub credentials + ~16 GB disk not available here. This is *the* accepted constraint.
- Real cETH bridge mint (we keep the `CethMintOffer` faucet locally).
- Production CIP-0103 wallet provider (e.g. 5N Loop) — the browser has no wallet extension here; Phase 3 uses the ledger's interactive-submission primitive as the real stand-in.
- Keycloak / OAuth2 identity — the dev-JWT minter in the BFF is the swap point; wiring Keycloak is documented, not built.
- Registry off-ledger **choice-context HTTP API** for fully-interoperable allocations — we use JSON API `disclosedContracts` directly (the same mechanism, minus the registry's hosted endpoint).
- PQS/Postgres read model — the sandbox's in-process store is sufficient for the demo; noted as productionization.

---

## 3. Architecture

```
┌────────────────────┐     HTTP/JSON        ┌───────────────────┐   gRPC :6865      ┌──────────────────────────┐
│  React SPA          │ ───────────────────► │  Thin Node BFF     │ ────────────────► │  dpm sandbox              │
│  (3 dashboards)     │   REST shaped like   │  (server/)         │   JSON API v2     │  Canton 3.5.6 participant │
│  ledgerApi.ts       │ ◄─────────────────── │  • mint per-role    │   :7575  ────────►│  • AegisFlow DAR          │
│  VITE_LEDGER=live   │   LedgerService      │    dev JWT          │ ◄──────────────── │  • parties allocated      │
│  (mock = fallback)  │                      │  • wrap JSON API    │                   │  • cETH minted + seeded   │
└────────────────────┘                      │  • fetch disclosure │                   └──────────────────────────┘
                                             └───────────────────┘
```

**Why a BFF (chosen over Vite-proxy / direct-browser):**
- Solves CORS once, server-side (browser never calls the ledger directly).
- Keeps signing tokens off the browser except as short-lived dev JWTs it receives from a trusted origin.
- Owns the two things that are awkward in a browser: **JWT minting** and **disclosure-blob fetching** for the allocation exercise.
- Is the natural **swap point to production**: replace the dev-JWT minter with Keycloak and the JSON-API calls with the Spring Boot backend, and the SPA is untouched.

### 3.1 Component boundaries (isolation & single-purpose)

| Unit | Path | Does | Depends on |
|---|---|---|---|
| Canton config + bootstrap | `ledger/canton.conf`, `ledger/bootstrap.canton` | Boot one participant with gRPC + JSON API v2 enabled, dev auth, DAR auto-upload | Canton (dpm) |
| Seed script | `ledger/seed/Seed.daml` (Daml Script) or BFF seed routine | Allocate parties, mint cETH, create the demo invoices/offers/settlements on-ledger | live node |
| Ledger client lib | `server/src/ledger/*.ts` | Typed thin wrapper over JSON Ledger API v2: `submit`, `query ACS`, `exercise`, `fetchDisclosed` | live node, JWT minter |
| JWT minter | `server/src/auth/jwt.ts` | Produce dev tokens with `actAs`/`readAs` party claims per role | (dev secret) |
| BFF HTTP API | `server/src/routes/*.ts` | Expose `LedgerService`-shaped endpoints per role; map ledger errors → typed HTTP errors | ledger client, JWT minter |
| Frontend live client | `frontend/src/data/ledgerApi.ts` | Implement the existing `LedgerService` interface against the BFF | BFF |
| Env toggle | `frontend/src/data/index.ts` | Choose `mock` vs `live` service by `VITE_LEDGER` | both clients |
| E2E proof | `scripts/verify-live.sh` + `server/src/e2e/flow.ts` | Boot → seed → run full flow against live node → assert atomic DvP | all of the above |

Each unit is independently testable: the ledger client against the raw node, the BFF against a running node, the frontend live client against a running BFF.

---

## 4. Data flow — the atomic DvP against the real ledger

The hard part is `FactoringProposal_Accept` (funder-controlled), which calls `AllocationFactory_Allocate` on `CethRules` (registry-signed) and passes the funder's holding cids. On a live ledger the funder cannot *see* `CethRules` (signatory = registry, no observer), so the command must carry **disclosed contracts**.

```
1. BFF (as funder) queries ACS → finds FactoringProposal (funder is observer ✓) and funder's Ceth holdings ✓
2. BFF (as registry, or via a read token) fetches CethRules + its createdEventBlob  ── the disclosure blob
3. BFF submits, as funder, ExerciseCommand FactoringProposal_Accept
      with disclosedContracts = [ CethRules {contractId, createdEventBlob, templateId} ]
      → ledger runs: allocate cETH (locks funder holdings, returns change) → create EscrowSettlement
4. BFF submits, as registry, ExerciseCommand EscrowSettlement_Settle
      → ATOMIC: Allocation_ExecuteTransfer (cETH funder→issuer) + VerifiedInvoice_Reassign (title issuer→funder)
5. BFF re-queries ACS → returns new Settlement + updated Invoice ownership to the SPA
```

**Fallback if JSON-API disclosure proves blocked in 3.5.6:** add `observer registry-public` (a widely-shared party) or the funder set to `CethRules` so the factory is visible without explicit disclosure. This is a contract change; it is the documented `choice-context`-free dev shortcut and is called out as such. The Daml Script suite already proves the disclosed-contract path works via `submitWithDisclosures`, so this is a transport concern, not a logic one.

---

## 5. Auth model (dev)

- The node runs with **unsafe/dev JWT auth** (HMAC shared secret) — real authenticated participant, but tokens minted locally instead of by Keycloak.
- The BFF mints a token per role: `supplier → actAs [Meridian]`, `funder → actAs [Blackpine]`, `auditor → readAs [Regulator]`, plus a `registry` operator token used only for allocation/settlement execution.
- **This is real ledger-enforced authorization:** a funder token literally cannot read offers not disclosed to it, and cannot settle. The privacy story stops being simulated.
- **Swap to production:** replace `server/src/auth/jwt.ts` with a Keycloak client-credentials/authorization-code flow. No route or frontend change.

---

## 6. Error handling

- Ledger client throws typed `LedgerError { status, code, cause }` from non-2xx JSON API responses.
- BFF routes map these to HTTP `409` (contract-state/precondition, e.g. expired proposal, underfunded), `403` (auth/party), `502` (node unreachable), `400` (bad input).
- Frontend `ledgerApi.ts` surfaces these; `SettlementModal` and the views render a real failure state (`TxPhase = "failed"` with the ledger message) instead of always succeeding.
- The mock service is updated to be able to *simulate* a failure path too, so the UI's error rendering is exercised even in `mock` mode.

---

## 7. Testing & verification strategy

| Layer | How verified | Gate |
|---|---|---|
| Contracts (unchanged logic) | existing `dpm test` (6 scripts) | must stay green |
| Node bring-up | `scripts/verify-live.sh` boots node, waits for JSON API health, confirms DAR + parties | node ready |
| End-to-end on live ledger | `server/src/e2e/flow.ts` runs the full flow via JSON API v2 and asserts: funder owns invoice, issuer received `askAmount` cETH, funder got the change | **authoritative proof** |
| BFF | integration test hitting a running node: role-scoped ACS reads enforce disclosure | per-role isolation holds |
| Frontend live | `npm run build` clean + manual browser run against BFF (documented steps) driving the flow | SPA drives real node |
| Regression | `mock` mode still builds and renders (fallback intact) | no regression |

Every phase ends with a concrete, runnable verification command; nothing is claimed "done" without observed output.

---

## 8. Phased plan (each phase independently verifiable)

- **Phase 0 — Live node.** `ledger/canton.conf` + `bootstrap.canton` enabling gRPC + JSON API v2 + dev auth + DAR auto-upload; seed script for parties/cETH/book; `scripts/verify-live.sh` boot+health. *Done when:* JSON API health responds and ACS query returns seeded contracts.
- **Phase 1 — Real E2E via Node driver.** Ledger client lib + JWT minter + `e2e/flow.ts`. Resolve the disclosure mechanism (or apply §4 fallback). *Done when:* full flow runs against the live node and DvP assertions pass.
- **Phase 2 — BFF + frontend on live ledger.** BFF routes shaped like `LedgerService`; `ledgerApi.ts`; env toggle; real error handling in UI; mock failure-path parity. *Done when:* the SPA drives the real node end-to-end in a browser.
- **Phase 3 (stretch) — Real external-signing leg.** Route funding through JSON API v2 interactive `prepare → sign → execute`. *Done when:* funding executes via a prepared+signed submission, replacing the `setTimeout` lifecycle.
- **Docs — always.** Correct RUNBOOK `dpm sandbox` usage; README real-vs-demo table; `verify-live.sh` documented.

---

## 9. Remaining production gap (documented, NOT built)

1. Deploy to shared Canton (Docker LocalNet / DevNet / MainNet) — creds + disk.
2. Real cETH **bridge mint** replacing the `CethMintOffer` faucet.
3. Production **CIP-0103 wallet** provider (5N Loop) via `@canton-network/dapp-sdk`.
4. Registry **off-ledger choice-context HTTP API** for interoperable allocations.
5. **Keycloak** identity replacing the dev-JWT minter.
6. **PQS + Postgres** read model + the cn-quickstart Spring Boot backend replacing the BFF.

Each is a documented swap at a boundary this design already isolates.

---

## 10. Key risks & mitigations

| Risk | Mitigation |
|---|---|
| JSON Ledger API v2 not enabled by default in this Canton 3.5.6 | Resolve config key in Phase 0 first; it is a standard participant `http-ledger-api`/`json-api` block. Fallback: drive Phase 1 proof over gRPC while frontend uses JSON API. |
| `disclosedContracts` handling over JSON API awkward | §4 fallback: make `CethRules` observable to funders (documented dev shortcut); logic already proven by the Script suite. |
| Scratchpad DPM is ephemeral (session reset) | `scripts/verify-live.sh` re-bootstraps DPM from `~/.dpm-dl/dpm-sdk.tar.gz` (per build-env memory). |
| `/home` only ~12 GB free | Keep node data dir + logs under `/tmp` (p3, 73 GB); source stays on `/home`. |
| Long-running JVM node in a session | Run node in background with a port/health file; `verify-live.sh` manages lifecycle and tears it down. |
