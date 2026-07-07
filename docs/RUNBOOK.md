# AegisFlow — Runbook

Three ways to run AegisFlow, from lightest to full production stack. All are local.

---

## Prerequisites

| Tool | Needed for |
|---|---|
| `curl`, `bash` | fetching the DPM toolchain |
| Node 20+ / npm | the frontend |
| Docker + ~16 GB free disk + Docker Hub login | (optional) the full cn-quickstart LocalNet stack |

The Daml toolchain (DPM 3.5.2) is fetched automatically by `scripts/verify.sh` — **no Nix, sudo, or Docker required** for the contract layer. On a machine set up with Nix + direnv, `direnv allow` inside `cn-quickstart/` provides the same toolchain.

---

## 1. Verify the smart contracts (authoritative correctness proof)

```bash
./scripts/verify.sh
```
Expected tail:
```
AegisFlow.Tests.Flow:testFactoringHappyPath: ok, 4 active contracts, 8 transactions.
AegisFlow.Tests.Negative:testUninvitedFunderCannotSee: ok, ...
AegisFlow.Tests.Negative:testExpiredProposalRejected: ok, ...
AegisFlow.Tests.Negative:testUnderfundedRejected: ok, ...
AegisFlow.Tests.Negative:testNonOperatorCannotSettle: ok, ...
✅ AegisFlow verified: cETH (CIP-0056), invoice factoring, and atomic DvP all pass.
```
`testFactoringHappyPath` executes the exact pilot scenario: a $50,000 invoice is created, verified, offered privately, funded with 48,000 cETH, and **settled atomically** (funder receives title, supplier receives cETH, funder keeps the 2,000 cETH change — all in one transaction).

---

## 2. Run the frontend (3 role dashboards + atomic-DvP demo)

```bash
cd frontend
npm install
npm run dev            # http://localhost:5173  (or `npm run build && npm run preview`)
```
Then in the browser:
1. **Supplier** — create an invoice, click *Verify*, then *Offer* (choose which funders may see it).
2. **Funder** — the offer appears in the *private order book* (note "N sealed (not disclosed to you)"); click **Fund with cETH** and watch the atomic DvP settlement: `pending → signed → executed`.
3. **Auditor** — read-only custody history; commercial terms are **redacted** (need-to-know).

The frontend runs on a typed mock `LedgerService` that mirrors the Daml contract shape, so it renders fully with no backend. To point it at a real backend, replace the method bodies in `frontend/src/data/mockLedger.ts` (the component tree is untouched).

---

## 3. Deploy to a real local Canton node (no Docker)

DPM bundles an open-source Canton node. Bring it up with the AegisFlow DAR pre-loaded:

```bash
# (DPM on PATH — see scripts/verify.sh for the userspace bootstrap)
DAR=cn-quickstart/quickstart/daml/aegisflow-tests/.daml/dist/aegisflow-tests-1.0.0.dar
dpm sandbox --dar "$DAR" \
  --ledger-api-port 6865 --admin-api-port 6866 --json-api-port 7575 \
  --canton-port-file /tmp/aegis-ports.json
```
This is a genuine Canton participant with the Ledger gRPC API (6865) and JSON Ledger API v2 (7575). Inspect it with `dpm canton-console`.

> **Note (real-ledger explicit disclosure).** Running the full funding flow against a live ledger requires disclosing the registry's allocation factory and the invoice to the counterparties via the Ledger API's *disclosed-contracts* / choice-context mechanism (the in-memory test does this with `queryDisclosure`/`submitWithDisclosures`). In production this is handled by the registry's off-ledger choice-context HTTP API. The in-memory suite (step 1) is the authoritative proof of the full flow.

---

## 4. Full production stack (cn-quickstart LocalNet)

The complete institutional stack — two Canton participants, Super Validator, global synchronizer, PostgreSQL + PQS, **Keycloak OAuth2**, and the Spring Boot backend — ships with cn-quickstart:

```bash
cd cn-quickstart          # install Nix 2.24.10 + direnv first
direnv allow              # fetches DPM 3.5.2
docker login              # required to pull Splice/Canton images
cd quickstart
make setup                # choose OAuth2; disable observability to save RAM
make build && make start  # app UI at http://app-provider.localhost:3000
```
The AegisFlow DAR is registered in `daml/multi-package.yaml`; mount it into the `splice-onboarding` service to auto-upload at init. Requires ~8 GB RAM to Docker and several GB of disk.

---

## Push to real Canton (DevNet / MainNet) — checklist

- [ ] Replace the demo cETH faucet (`CethMintOffer`) with the real cETH bridge mint.
- [ ] Point the participant at DevNet/MainNet (config + onboarding credentials).
- [ ] Wire the registry's off-ledger choice-context HTTP API for interoperable allocations.
- [ ] Swap the frontend's mock `LedgerService` for the backend OpenAPI / JSON-API client.
- [ ] Move DvP signing onto a production CIP-0103 wallet (e.g. 5N Loop) via `@canton-network/dapp-sdk`.
