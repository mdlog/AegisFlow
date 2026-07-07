# AegisFlow Production-Prep (Real Local Ledger) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace AegisFlow's mocked runtime with a real integration against a live local Canton node (`dpm sandbox`, JSON Ledger API v2) fronted by a thin Node BFF, so the only remaining step to production is deploying to a shared Canton network.

**Architecture:** React SPA → thin Node/Express BFF (mints per-role dev JWTs, wraps JSON Ledger API v2, fetches disclosure blobs) → `dpm sandbox` Canton 3.5.6 participant with the AegisFlow DAR. The frontend selects `mock` vs `live` at build time via `VITE_LEDGER`; the live adapter keeps a cache + poller so the existing synchronous view code is unchanged.

**Tech Stack:** Canton 3.5.6 (via DPM 3.5.2), Daml 3.5.2 / LF 2.1, Node 22 + TypeScript, Express, `jsonwebtoken`, native `fetch`, Vitest (server tests), React 18 + Vite 6 (existing), Daml Script (seeding).

## Global Constraints

- Daml SDK: **3.5.2**, LF target **2.1** (`--target=2.1`). Do not change the DAR's LF version.
- Do **NOT** use `@daml/react` / `@daml/ledger` / `@daml/types` (Canton 2.x-only). Consume JSON Ledger API v2 via raw `fetch`.
- Existing `dpm test` (6 Daml Script scenarios) must stay green — contract *logic* is frozen; the only permitted contract change is the §4-fallback observer addition to `CethRules`, and only if disclosure over JSON API is confirmed blocked.
- Keep the mock service intact and working (`VITE_LEDGER=mock` is the fallback). No regression to the mock demo.
- Node data dir + logs live under `/tmp` (p3, 73 GB free); source stays on `/home` (p4, ~12 GB free).
- DPM toolchain: if `dpm` is not on PATH, bootstrap from `~/.dpm-dl/dpm-sdk.tar.gz` into a `/tmp` scratchpad (see `scripts/verify-live.sh`). Never download the 1.1 GB SDK onto `/home`.
- Ledger application id: `aegisflow`. Instrument id: `cETH`. Demo parties & amounts mirror `frontend/src/data/mockLedger.ts` and `aegisflow-tests` fixtures exactly.
- Frontend `LedgerService` reads stay **synchronous** (cache-backed) and the `subscribe(cb)` / `emit()` store contract is preserved so `useLedger()` keeps working.

---

## File structure

**New — ledger runtime**
- `ledger/canton.conf` — sandbox config: one participant, gRPC Ledger API + JSON Ledger API v2 + dev (unsafe HMAC) auth.
- `ledger/bootstrap.canton` — startup script: connect domain, upload AegisFlow DAR.
- `ledger/seed/daml.yaml`, `ledger/seed/daml/Seed.daml` — Daml Script that allocates parties, mints cETH, and creates the demo invoices/offers/settlements on-ledger.
- `ledger/parties.json` — written by the seed run: `{ role/name → partyId }` map consumed by the BFF.

**New — BFF (`server/`)**
- `server/package.json`, `server/tsconfig.json`, `server/vitest.config.ts`
- `server/src/config.ts` — env (ports, JSON API base URL, JWT secret, party map path).
- `server/src/auth/jwt.ts` — `mintToken(actAs, readAs)`, `tokenForRole(role)`.
- `server/src/ledger/types.ts` — `LedgerError`, JSON API request/response shapes we use.
- `server/src/ledger/client.ts` — `submitAndWait`, `queryActiveContracts`, low-level `post`.
- `server/src/ledger/disclosure.ts` — `fetchDisclosed(templateId, contractId, asParty)` → `{templateId, contractId, createdEventBlob}`.
- `server/src/ledger/aegis.ts` — domain mapping: ACS contracts → `Invoice`/`FactoringOffer`/`Settlement`/`Holding`/`Portfolio`; command builders.
- `server/src/flow.ts` — `runFactoringFlow()` orchestration reused by E2E and by `fundOffer`.
- `server/src/routes/reads.ts`, `server/src/routes/writes.ts` — Express routers (LedgerService shape).
- `server/src/errors.ts` — `LedgerError` → HTTP status mapping middleware.
- `server/src/app.ts` — Express app assembly; `server/src/index.ts` — listen.
- `server/src/e2e/flow.test.ts` — Phase-1 authoritative E2E proof (runs against live node).

**New — scripts**
- `scripts/verify-live.sh` — boot node (background + health/port file), seed, run E2E proof, report, teardown.

**Modified — frontend**
- `frontend/src/data/live.ts` — **new** live adapter (cache + poller + BFF calls), same exports as `mockLedger.ts`.
- `frontend/src/data/index.ts` — **new** facade re-exporting mock or live per `import.meta.env.VITE_LEDGER`.
- `frontend/src/data/mockLedger.ts` — add a `simulateFailure` flag + failure path for error-render parity.
- `frontend/src/hooks.ts:2` — import `subscribe` from `./data/index` not `./data/mockLedger`.
- `frontend/src/views/*.tsx`, `frontend/src/components/SettlementModal.tsx` — change data imports from `../data/mockLedger` to `../data/index`.
- `frontend/src/lib/wallet.ts` — add a real `LiveCantonProvider` (Phase 3) alongside the mock; `getProvider()` picks by env.
- `frontend/.env.example`, `frontend/vite.config.ts` — `VITE_LEDGER`, `VITE_BFF_URL`, dev proxy.

**Modified — docs**
- `docs/RUNBOOK.md` — correct the `dpm sandbox` invocation; add the live-ledger section.
- `README.md` — real-vs-demo table update.

---

## Phase 0 — Live Canton node

### Task 1: Canton sandbox config with JSON Ledger API v2 + dev auth + DAR upload

**Files:**
- Create: `ledger/canton.conf`, `ledger/bootstrap.canton`
- Create: `scripts/lib/dpmenv.sh` (sourced DPM bootstrap helper)

**Interfaces:**
- Produces: a running participant reachable at gRPC `localhost:6865` and JSON Ledger API v2 `http://localhost:7575`, with dev HMAC JWT auth (secret `aegis-dev-secret`), the `aegisflow-1.0.0.dar` uploaded, and a writable data/log dir under `/tmp`.

- [ ] **Step 1: Write the DPM bootstrap helper** `scripts/lib/dpmenv.sh`

```bash
#!/usr/bin/env bash
# Put dpm on PATH, bootstrapping from the cached tarball if needed. Keeps the
# 3.7 GB DPM home on /tmp (p3), never on /home (p4, low space).
set -euo pipefail
if command -v dpm >/dev/null 2>&1; then return 0 2>/dev/null || exit 0; fi
SP="${AEGIS_SP:-/tmp/aegis-dpm}"
export DPM_HOME="$SP/dpm"
if [ ! -x "$DPM_HOME/bin/dpm" ]; then
  mkdir -p "$DPM_HOME"
  tar --strip-components=1 -C "$DPM_HOME" -xzf "$HOME/.dpm-dl/dpm-sdk.tar.gz"
  "$DPM_HOME/bin/dpm" bootstrap "$DPM_HOME"
fi
export PATH="$DPM_HOME/bin:$PATH"
```

- [ ] **Step 2: Write `ledger/canton.conf`**

```hocon
canton {
  participants.aegis {
    storage.type = memory
    admin-api.port = 6866
    ledger-api {
      port = 6865
      auth-services = [{ type = unsafe-jwt-hmac-256, secret = "aegis-dev-secret" }]
    }
    http-ledger-api {
      server { port = 7575, address = "0.0.0.0" }
    }
  }
  sequencers.seq { storage.type = memory, public-api.port = 6867, admin-api.port = 6868 }
  mediators.med  { admin-api.port = 6869 }
}
canton.parameters.non-standard-config = yes
```

Note: exact key names for the JSON API block are version-specific. If the node rejects `http-ledger-api`, Step 4 discovers the correct key from the reference config (see Step 4b).

- [ ] **Step 3: Write `ledger/bootstrap.canton`**

```scala
// Wire the in-process topology, then upload the AegisFlow DAR.
import better.files.File
nodes.local.start()
seq.health.wait_for_initialized()
aegis.health.wait_for_initialized()
aegis.domains.connect_local(seq, alias = "local")
aegis.dars.upload("cn-quickstart/quickstart/daml/aegisflow/.daml/dist/aegisflow-1.0.0.dar")
println("AEGIS_NODE_READY")
```

- [ ] **Step 4: Boot the node and verify JSON API answers**

Run (from repo root):
```bash
source scripts/lib/dpmenv.sh
mkdir -p /tmp/aegis-node/log
cd /tmp/aegis-node && dpm sandbox \
  -c "$OLDPWD/ledger/canton.conf" \
  --bootstrap "$OLDPWD/ledger/bootstrap.canton" \
  --log-file-name /tmp/aegis-node/log/canton.log --no-tty &
# wait for readiness marker, then probe JSON API
( tail -f /tmp/aegis-node/log/canton.log & ) | grep -q AEGIS_NODE_READY
curl -sf http://localhost:7575/v2/version
```
Expected: `curl` returns a JSON version payload (non-empty, HTTP 200).

- [ ] **Step 4b (only if Step 4 fails on the JSON API):** discover the correct config key.

```bash
source scripts/lib/dpmenv.sh
# reference.conf inside the canton component documents every key
find "$DPM_HOME" -name 'reference.conf' -path '*canton*' -exec grep -l 'json\|http' {} \;
# grep the participant block for the http/json api key and correct canton.conf
```
Update `ledger/canton.conf` with the discovered key, re-run Step 4.

- [ ] **Step 5: Commit**

```bash
git add ledger/canton.conf ledger/bootstrap.canton scripts/lib/dpmenv.sh
git commit -m "feat(ledger): canton sandbox config with JSON Ledger API v2 + dev auth"
```

---

### Task 2: On-ledger seed (parties, cETH, demo book) via Daml Script

**Files:**
- Create: `ledger/seed/daml.yaml`, `ledger/seed/daml/Seed.daml`
- Create (output): `ledger/parties.json`

**Interfaces:**
- Consumes: running node (Task 1), `aegisflow-1.0.0.dar`.
- Produces: on-ledger `CethRules` (registry), minted `Ceth` holdings for funders, demo `VerifiedInvoice`/`FactoringProposal`/settled invoices matching `mockLedger.ts`; a `parties.json` map `{registry, meridian, volta, aero, hansa, blackpine, kestrel, aurora, regulator}`.

- [ ] **Step 1: Write `ledger/seed/daml.yaml`**

```yaml
sdk-version: 3.5.2
name: aegisflow-seed
source: daml
version: 1.0.0
dependencies: [daml-prim, daml-stdlib, daml-script]
data-dependencies:
  - ../../cn-quickstart/quickstart/daml/aegisflow/.daml/dist/aegisflow-1.0.0.dar
  - ../../cn-quickstart/quickstart/daml/dars/splice-api-token-metadata-v1-1.0.0.dar
  - ../../cn-quickstart/quickstart/daml/dars/splice-api-token-holding-v1-1.0.0.dar
  - ../../cn-quickstart/quickstart/daml/dars/splice-api-token-allocation-v1-1.0.0.dar
  - ../../cn-quickstart/quickstart/daml/dars/splice-api-token-allocation-instruction-v1-1.0.0.dar
build-options: [--target=2.1]
```

- [ ] **Step 2: Write `ledger/seed/daml/Seed.daml`** — allocate parties, create `CethRules`, mint cETH to funders, and reproduce the `mockLedger.ts` book (INV-2041 offered to Blackpine+Aurora at 48000; INV-2035 offered to Kestrel only; INV-2038/2029 already funded; etc.). Reuse the propose/accept helpers from `aegisflow-tests/Fixtures.daml` as a reference (copy the patterns, do not import the test package).

```daml
module Seed where

import Daml.Script
import DA.Time (days)
import AegisFlow.Token
import AegisFlow.Invoice
import AegisFlow.Factoring
import Splice.Api.Token.HoldingV1 qualified as V1

data Parties = Parties with
  registry, meridian, volta, aero, hansa, blackpine, kestrel, aurora, regulator : Party

seed : Script Parties
seed = do
  let alloc n = allocatePartyByHint (PartyIdHint n)
  registry  <- alloc "AegisRegistry"
  meridian  <- alloc "Meridian";   volta   <- alloc "Volta"
  aero      <- alloc "Continental"; hansa  <- alloc "Hansa"
  blackpine <- alloc "Blackpine";  kestrel <- alloc "Kestrel"; aurora <- alloc "Aurora"
  regulator <- alloc "Regulator"
  -- rules + faucet mint (registry offers, funder accepts)
  _rules <- submit registry $ createCmd CethRules with admin = registry
  mintCeth registry blackpine 250000.0
  -- verified invoice INV-2041 (Meridian issuer, Continental verifier), then offer
  prop <- submit meridian $ createCmd InvoiceProposal with
    issuer = meridian; verifier = aero; invoiceId = "INV-2041"
    debtorRef = "PO-CA-88213"; faceAmount = 50000.0; dueDate = ... -- see fixtures
  vi <- submit aero $ exerciseCmd prop InvoiceProposal_Accept
  _  <- submit meridian $ createCmd FactoringProposal with
    issuer = meridian; registry; funders = [blackpine, aurora]
    invoiceCid = vi; dealId = "DEAL-2041"; faceAmount = 50000.0
    askAmount = 48000.0; expiresAt = ... -- now + 2 days
  -- ... remaining book entries mirroring mockLedger.ts ...
  pure Parties with ..

mintCeth : Party -> Party -> Decimal -> Script ()
mintCeth registry owner amount = do
  offer <- submit registry $ createCmd CethMintOffer with registry; owner; amount
  _ <- submit owner $ exerciseCmd offer CethMintOffer_Accept
  pure ()
```

- [ ] **Step 3: Mint a dev token for the seed run and execute it against the live node**

```bash
source scripts/lib/dpmenv.sh
# an admin/wildcard dev token (actAs/readAs all parties) — HMAC over the shared secret
# helper prints a JWT to stdout; see server/src/auth/jwt.ts (Task 4) or inline node one-liner
node scripts/mint-admin-token.mjs > /tmp/aegis-node/admin.jwt   # created in Task 4 Step 1
( cd ledger/seed && dpm build && dpm script \
    --dar .daml/dist/aegisflow-seed-1.0.0.dar \
    --script-name Seed:seed \
    --ledger-host localhost --ledger-port 6865 \
    --access-token-file /tmp/aegis-node/admin.jwt \
    --output-file "$OLDPWD/ledger/parties.json" )
```
Expected: `dpm script` prints `ok`; `ledger/parties.json` contains the 9 party ids.

- [ ] **Step 4: Verify seeded ACS via JSON API**

```bash
curl -sf -H "Authorization: Bearer $(cat /tmp/aegis-node/admin.jwt)" \
  -X POST http://localhost:7575/v2/state/active-contracts \
  -H 'Content-Type: application/json' \
  -d '{"filter":{"filtersByParty":{}},"verbose":true}' | head -c 400
```
Expected: JSON array including `FactoringProposal` and `VerifiedInvoice` contracts. (If the request shape errors, confirm the v2 ACS body against `GET /docs/openapi` and adjust — recorded once in `server/src/ledger/client.ts`.)

- [ ] **Step 5: Commit**

```bash
git add ledger/seed
git commit -m "feat(ledger): Daml Script seed — parties, cETH mint, demo factoring book"
```

---

### Task 3: `scripts/verify-live.sh` — one-command boot + seed + teardown

**Files:**
- Create: `scripts/verify-live.sh`

**Interfaces:**
- Produces: a script that boots the node in the background, waits for `AEGIS_NODE_READY`, runs the seed, and (later) the E2E test; writes `/tmp/aegis-node/ready` on success; tears the node down on exit via a trap.

- [ ] **Step 1: Write `scripts/verify-live.sh`** (node lifecycle with trap-based teardown; sources `dpmenv.sh`; boots node; waits for readiness marker with a timeout; runs seed; leaves node up for `--keep`, else kills the process group).

- [ ] **Step 2: Run it and verify**

Run: `./scripts/verify-live.sh --keep`
Expected tail: `✅ node up on :6865/:7575, DAR uploaded, book seeded (9 parties)`

- [ ] **Step 3: Commit**

```bash
git add scripts/verify-live.sh
git commit -m "feat(ledger): verify-live.sh boots + seeds a real Canton node"
```

---

## Phase 1 — Real end-to-end via Node driver

### Task 4: BFF scaffold + JWT minter

**Files:**
- Create: `server/package.json`, `server/tsconfig.json`, `server/vitest.config.ts`, `server/src/config.ts`, `server/src/auth/jwt.ts`
- Create: `scripts/mint-admin-token.mjs`
- Test: `server/src/auth/jwt.test.ts`

**Interfaces:**
- Produces:
  - `mintToken(actAs: string[], readAs?: string[]): string` — HMAC-256 JWT over secret, claim shape `{ "https://daml.com/ledger-api": { actAs, readAs, applicationId: "aegisflow" } }` (Daml audience claim). Adjust claim key to what the node accepts (verified in Task 2 Step 3).
  - `tokenForRole(role: "supplier"|"funder"|"auditor"|"registry"): string` — reads `ledger/parties.json`, maps role→party (`supplier→Meridian`, `funder→Blackpine`, `auditor→Regulator` readAs, `registry→AegisRegistry`).
  - `config` — `{ jsonApiUrl: "http://localhost:7575", jwtSecret: "aegis-dev-secret", appId: "aegisflow", partiesPath }`.

- [ ] **Step 1: Init the server package**

```bash
cd server && npm init -y
npm i express jsonwebtoken
npm i -D typescript @types/express @types/jsonwebtoken @types/node vitest tsx
```
Then write `tsconfig.json` (`"module":"NodeNext"`, `"strict":true`, `"outDir":"dist"`) and add scripts: `"dev":"tsx watch src/index.ts"`, `"test":"vitest run"`, `"build":"tsc"`.

- [ ] **Step 2: Write the failing test** `server/src/auth/jwt.test.ts`

```ts
import { describe, it, expect } from "vitest";
import jwt from "jsonwebtoken";
import { mintToken } from "./jwt";

describe("mintToken", () => {
  it("embeds actAs/readAs in the daml claim and verifies against the secret", () => {
    const tok = mintToken(["Alice::1"], ["Bob::2"]);
    const decoded = jwt.verify(tok, "aegis-dev-secret") as any;
    const claim = decoded["https://daml.com/ledger-api"];
    expect(claim.actAs).toEqual(["Alice::1"]);
    expect(claim.readAs).toEqual(["Bob::2"]);
    expect(claim.applicationId).toBe("aegisflow");
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `cd server && npx vitest run src/auth/jwt.test.ts`
Expected: FAIL — `Cannot find module './jwt'`.

- [ ] **Step 4: Write `server/src/config.ts` and `server/src/auth/jwt.ts`**

```ts
// config.ts
export const config = {
  jsonApiUrl: process.env.AEGIS_JSON_API ?? "http://localhost:7575",
  jwtSecret: process.env.AEGIS_JWT_SECRET ?? "aegis-dev-secret",
  appId: "aegisflow",
  partiesPath: process.env.AEGIS_PARTIES ?? new URL("../../../ledger/parties.json", import.meta.url).pathname,
};
```

```ts
// auth/jwt.ts
import jwt from "jsonwebtoken";
import { readFileSync } from "node:fs";
import { config } from "../config.js";

export function mintToken(actAs: string[], readAs: string[] = []): string {
  return jwt.sign(
    { "https://daml.com/ledger-api": { actAs, readAs, applicationId: config.appId } },
    config.jwtSecret,
    { algorithm: "HS256", expiresIn: "1h" },
  );
}

type Role = "supplier" | "funder" | "auditor" | "registry";
export function tokenForRole(role: Role): string {
  const p = JSON.parse(readFileSync(config.partiesPath, "utf8")) as Record<string, string>;
  const map: Record<Role, () => string> = {
    supplier: () => mintToken([p.meridian]),
    funder:   () => mintToken([p.blackpine]),
    auditor:  () => mintToken([], [p.regulator]),
    registry: () => mintToken([p.registry]),
  };
  return map[role]();
}
```

Also write `scripts/mint-admin-token.mjs` (imports `mintToken` with actAs = all party ids once seeded, or a wildcard admin token for the seed run before `parties.json` exists — use a static admin token minted with actAs of a hint list).

- [ ] **Step 5: Run test to verify it passes**

Run: `cd server && npx vitest run src/auth/jwt.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add server ledger/.gitignore scripts/mint-admin-token.mjs
git commit -m "feat(bff): server scaffold + per-role dev JWT minter"
```

---

### Task 5: Ledger client — submit & query over JSON Ledger API v2

**Files:**
- Create: `server/src/ledger/types.ts`, `server/src/ledger/client.ts`
- Test: `server/src/ledger/client.test.ts` (integration — requires a running node from `verify-live.sh --keep`)

**Interfaces:**
- Consumes: `mintToken`/`tokenForRole` (Task 4), running node.
- Produces:
  - `class LedgerError extends Error { status:number; code:string; cause?:unknown }`
  - `post<T>(path: string, body: unknown, token: string): Promise<T>` — throws `LedgerError` on non-2xx.
  - `queryActiveContracts(templateIds: string[], token: string): Promise<ActiveContract[]>` where `ActiveContract = { templateId:string; contractId:string; payload:any; createdEventBlob:string }`.
  - `submitAndWait(cmds: Command[], token: string, disclosed?: Disclosed[]): Promise<SubmitResult>` where `Command` is `{ CreateCommand } | { ExerciseCommand }`, `Disclosed = { templateId; contractId; createdEventBlob }`, `SubmitResult` exposes `events` and any created contract ids.

- [ ] **Step 1: Write the failing integration test** `server/src/ledger/client.test.ts`

```ts
import { describe, it, expect } from "vitest";
import { queryActiveContracts } from "./client";
import { tokenForRole } from "../auth/jwt";

// Requires: ./scripts/verify-live.sh --keep  (node up + seeded)
describe("queryActiveContracts (live node)", () => {
  it("registry sees the seeded FactoringProposal", async () => {
    const tok = tokenForRole("registry");
    const acs = await queryActiveContracts(["*"], tok); // '*' = all templates in the AegisFlow pkg
    const deals = acs.filter((c) => c.templateId.includes("FactoringProposal"));
    expect(deals.length).toBeGreaterThan(0);
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `./scripts/verify-live.sh --keep && cd server && npx vitest run src/ledger/client.test.ts`
Expected: FAIL — module/export missing.

- [ ] **Step 3: Implement `types.ts` + `client.ts`** — `post` wraps `fetch` with the Bearer token, throws `LedgerError` mapping the JSON API error body. `queryActiveContracts` POSTs to `/v2/state/active-contracts` with the confirmed body (from Task 2 Step 4) and normalizes each entry to `{templateId, contractId, payload, createdEventBlob}`. `submitAndWait` POSTs to `/v2/commands/submit-and-wait` with `{ commands:{ applicationId, commandId, actAs:<from token>, commands, disclosedContracts } }`. Show the full implementation of both functions (JSON shapes as confirmed against the node; keep the normalization in one place so later tasks never touch raw JSON).

- [ ] **Step 4: Run to verify it passes**

Run: `cd server && npx vitest run src/ledger/client.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server/src/ledger/types.ts server/src/ledger/client.ts server/src/ledger/client.test.ts
git commit -m "feat(bff): JSON Ledger API v2 client (submit + ACS query, typed errors)"
```

---

### Task 6: Disclosure fetch for the allocation factory

**Files:**
- Create: `server/src/ledger/disclosure.ts`
- Test: `server/src/ledger/disclosure.test.ts` (live)

**Interfaces:**
- Consumes: `queryActiveContracts` (Task 5).
- Produces: `fetchDisclosed(templateSubstr: string, token: string): Promise<Disclosed>` — finds the single active contract whose templateId matches (e.g. `"CethRules"`) readable by `token`, returns `{ templateId, contractId, createdEventBlob }`. Throws `LedgerError(404,"disclosure-not-found")` if absent.

- [ ] **Step 1: Write the failing test** — registry token fetches `CethRules` disclosure blob (non-empty `createdEventBlob`).
- [ ] **Step 2: Run to verify it fails.**
- [ ] **Step 3: Implement `fetchDisclosed`** (query as registry — the only stakeholder of `CethRules` — and project to the disclosure triple).
- [ ] **Step 4: Run to verify it passes.**
- [ ] **Step 5: Commit** — `feat(bff): fetch CethRules disclosure blob for funder allocation`.

> **Fallback gate:** if `submit-and-wait` with `disclosedContracts` for `FactoringProposal_Accept` is rejected in Task 7 due to a JSON-API disclosure limitation, apply the §4 fallback: add `observer funders` to `CethRules` in `Token.daml`, rebuild the DAR, re-run `dpm test` (must stay green), re-seed. Document the change in the task's commit and in the spec's risk table.

---

### Task 7: Factoring flow orchestration (create → verify → offer → fund → settle)

**Files:**
- Create: `server/src/ledger/aegis.ts` (command builders + ACS→domain mappers), `server/src/flow.ts`
- Test: covered by Task 8's E2E.

**Interfaces:**
- Consumes: `client` (Task 5), `disclosure` (Task 6), `tokenForRole` (Task 4).
- Produces (in `aegis.ts`):
  - Command builders: `createInvoiceProposalCmd`, `acceptInvoiceCmd`, `createFactoringProposalCmd`, `acceptFactoringCmd(dealCid, funderParty, rulesCid, holdingCids)`, `settleCmd(escrowCid)` — each returns a `Command` for `submitAndWait`.
  - Mappers: `toInvoice`, `toOffer`, `toSettlement`, `toHolding`, `toPortfolio` (ACS payload → `frontend` domain types, same field names as `frontend/src/types.ts`).
  - `TEMPLATE = { invoiceProposal, verifiedInvoice, factoringProposal, escrow, ceth, cethRules }` — fully-qualified template ids `<pkgId>:AegisFlow.<Module>:<Template>` resolved once from `queryActiveContracts` / `inspect-dar`.
- Produces (in `flow.ts`): `runFactoringFlow(dealId: string): Promise<{ invoiceOwner: string; issuerCeth: number; funderChange: number }>` — funds an offer as the funder (with disclosed `CethRules` + funder holding cids) then settles as the registry.

- [ ] **Step 1: Resolve template ids** — `dpm inspect-dar cn-quickstart/quickstart/daml/aegisflow/.daml/dist/aegisflow-1.0.0.dar` to get the package id; build `TEMPLATE` in `aegis.ts`.
- [ ] **Step 2: Implement command builders + mappers** in `aegis.ts` (full code; field names copied verbatim from `types.ts` and the Daml templates).
- [ ] **Step 3: Implement `runFactoringFlow`** in `flow.ts`:
  1. query offers as funder → find `dealId`; query funder `Ceth` holdings.
  2. `fetchDisclosed("CethRules", registryToken)`.
  3. `submitAndWait([acceptFactoringCmd(...)], funderToken, [cethRulesDisclosed])` → escrow cid.
  4. `submitAndWait([settleCmd(escrowCid)], registryToken)`.
  5. re-query and return `{ invoiceOwner, issuerCeth, funderChange }`.
- [ ] **Step 4: Commit** — `feat(bff): factoring flow orchestration over JSON API v2`.

---

### Task 8: Authoritative E2E proof against the live node

**Files:**
- Create: `server/src/e2e/flow.test.ts`
- Modify: `scripts/verify-live.sh` (append the E2E run)

**Interfaces:**
- Consumes: `runFactoringFlow` (Task 7), seeded node.

- [ ] **Step 1: Write the E2E test** `server/src/e2e/flow.test.ts`

```ts
import { describe, it, expect, beforeAll } from "vitest";
import { runFactoringFlow } from "../flow";
import { tokenForRole } from "../auth/jwt";
import { queryActiveContracts } from "../ledger/client";

describe("atomic DvP against the live Canton node", () => {
  it("funds DEAL-2041: funder gets title, issuer gets 48000 cETH, funder keeps change", async () => {
    const res = await runFactoringFlow("DEAL-2041");
    expect(res.invoiceOwner).toContain("Blackpine");   // title moved to funder
    expect(res.issuerCeth).toBe(48000);                 // supplier received the ask
    expect(res.funderChange).toBe(250000 - 48000);      // funder change = 202000
    // and the offer is gone / invoice funded
    const acs = await queryActiveContracts(["*"], tokenForRole("registry"));
    expect(acs.find((c) => c.templateId.includes("FactoringProposal") && c.payload.dealId === "DEAL-2041")).toBeUndefined();
  });
});
```

- [ ] **Step 2: Run against the live node**

Run: `./scripts/verify-live.sh --keep && cd server && npx vitest run src/e2e/flow.test.ts`
Expected: PASS — atomic DvP verified on a real ledger.

- [ ] **Step 3: Wire into `verify-live.sh`** so `./scripts/verify-live.sh` (no `--keep`) boots, seeds, runs this test, prints `✅ atomic DvP proven on a live Canton node`, and tears down.

- [ ] **Step 4: Commit** — `feat(bff): E2E proof — atomic DvP on a live Canton node`.

---

## Phase 2 — BFF HTTP surface + frontend on the live ledger

### Task 9: Express app + error-mapping middleware

**Files:** Create `server/src/errors.ts`, `server/src/app.ts`, `server/src/index.ts`. Test `server/src/errors.test.ts`.

**Interfaces:**
- Produces: `errorMiddleware(err, req, res, next)` mapping `LedgerError.code` → HTTP status (`precondition/expired/underfunded → 409`, `auth/party → 403`, `unreachable → 502`, else `400`), body `{ error, code }`. `createApp()` returns an Express app with JSON parsing, CORS for the SPA origin, `/health`, and the routers mounted.

- [ ] **Step 1:** failing test — a thrown `LedgerError(code:"expired")` yields HTTP 409 `{code:"expired"}`.
- [ ] **Step 2:** run, verify fail.
- [ ] **Step 3:** implement `errors.ts` + `app.ts` + `index.ts` (listen on `:8090`).
- [ ] **Step 4:** run, verify pass.
- [ ] **Step 5:** commit — `feat(bff): express app + typed error mapping`.

---

### Task 10: BFF read routes (role-scoped, LedgerService shape)

**Files:** Create `server/src/routes/reads.ts`. Test `server/src/routes/reads.test.ts` (live).

**Interfaces:**
- Produces GET endpoints keyed by an `X-Role` header (`supplier|funder|auditor`), each minting `tokenForRole(role)` and returning the same JSON the mock returns:
  - `GET /invoices` → `Invoice[]` (role-scoped: supplier=own, funder=owned, auditor=verified+).
  - `GET /offers` → `FactoringOffer[]` (only disclosed to the role's party — enforced by the token).
  - `GET /offers/sealed-count` → `{ count:number }`.
  - `GET /settlements` → `Settlement[]`.
  - `GET /portfolio` → `Portfolio`.

- [ ] **Step 1:** failing test — funder `GET /offers` returns DEAL-2041 but **not** DEAL-2035 (disclosed only to Kestrel); auditor cannot fetch a funder's portfolio.
- [ ] **Step 2:** run, verify fail.
- [ ] **Step 3:** implement `reads.ts` using `queryActiveContracts` + `aegis.ts` mappers, scoped by `tokenForRole`.
- [ ] **Step 4:** run, verify pass — **ledger-enforced selective disclosure proven over HTTP.**
- [ ] **Step 5:** commit — `feat(bff): role-scoped read routes (ledger-enforced privacy)`.

---

### Task 11: BFF write routes (create/verify/offer/fund)

**Files:** Create `server/src/routes/writes.ts`. Test `server/src/routes/writes.test.ts` (live).

**Interfaces:**
- Produces POST endpoints mirroring the mock mutations:
  - `POST /invoices` `{debtorRef, buyer, faceAmount, dueDate}` → creates `InvoiceProposal` as supplier, auto-accepts as buyer → `{invoiceId}`.
  - `POST /invoices/:id/verify` → (no-op if already accepted; kept for UI parity) → `{status}`.
  - `POST /offers` `{invoiceId, invitedFunders, askAmount, expiresDays}` → `FactoringProposal` as supplier → `{dealId}`.
  - `POST /offers/:dealId/fund` → runs `runFactoringFlow(dealId)` → `Settlement`. Errors (expired/underfunded) surface as 409 via the middleware.

- [ ] **Step 1:** failing test — `POST /offers/DEAL-2041/fund` returns a `Settlement` with `askAmount:48000`; funding an expired deal returns 409.
- [ ] **Step 2:** run, verify fail.
- [ ] **Step 3:** implement `writes.ts` (reuse `flow.ts` for fund; command builders for the rest).
- [ ] **Step 4:** run, verify pass.
- [ ] **Step 5:** commit — `feat(bff): write routes incl. atomic fund via runFactoringFlow`.

---

### Task 12: Frontend live adapter (cache + poller + BFF calls)

**Files:** Create `frontend/src/data/live.ts`. Test `frontend/src/data/live.test.ts` (mock `fetch`).

**Interfaces:**
- Consumes: BFF endpoints (Tasks 10–11).
- Produces: the **same named exports as `mockLedger.ts`** so it is drop-in — `REGISTRY, SUPPLIERS, BUYERS, FUNDERS, AUDITOR, ME, subscribe, listInvoicesFor, listOffersFor, sealedOfferCount, listSettlements, portfolioFor, invoiceById, createInvoice, verifyInvoice, offerInvoice, fundOffer`. Reads are **synchronous over an internal cache**; a poller (`setInterval`, 2 s) and post-mutation refetch keep the cache fresh and call `emit()`. Party constants come from `parties.json` served at `GET /parties` (fetched once at module init).

- [ ] **Step 1:** failing test — with `fetch` mocked to return a seeded book, after the initial refetch `listOffersFor(ME.funder)` returns the funder's offers and `subscribe` fires on refetch.
- [ ] **Step 2:** run, verify fail.
- [ ] **Step 3:** implement `live.ts` — internal `cache` object, `refetch()` (parallel GETs for current role), sync readers over `cache`, mutations = POST then `refetch()`. Role comes from a module-level `activeRole` (set by the view shell, defaulting to the current mock behavior).
- [ ] **Step 4:** run, verify pass.
- [ ] **Step 5:** commit — `feat(fe): live LedgerService adapter (cache + poll + BFF)`.

---

### Task 13: Frontend data facade + env toggle + wiring

**Files:** Create `frontend/src/data/index.ts`, `frontend/.env.example`. Modify `frontend/vite.config.ts`, `frontend/src/hooks.ts:2`, `frontend/src/views/*.tsx`, `frontend/src/components/SettlementModal.tsx`.

**Interfaces:**
- Produces: `frontend/src/data/index.ts` that does `export * from (VITE_LEDGER === "live" ? "./live" : "./mockLedger")` (via a small conditional re-export module, since `export *` can't be conditional — use `import.meta.env.VITE_LEDGER` to pick and re-export the chosen module's members explicitly).

- [ ] **Step 1:** create `data/index.ts` re-exporting the selected adapter; add `VITE_LEDGER`, `VITE_BFF_URL` to `.env.example`; add a Vite dev proxy `/bff → http://localhost:8090`.
- [ ] **Step 2:** rewrite imports in `hooks.ts`, all three views, and `SettlementModal.tsx` from `../data/mockLedger` → `../data/index`.
- [ ] **Step 3:** verify both modes build:

Run: `cd frontend && npm run build && VITE_LEDGER=live npm run build`
Expected: both succeed (38+ modules, no TS errors).

- [ ] **Step 4:** commit — `feat(fe): mock|live data facade via VITE_LEDGER`.

---

### Task 14: Real error rendering + mock failure parity + browser verification

**Files:** Modify `frontend/src/data/mockLedger.ts` (add `simulateFailure`), `frontend/src/components/SettlementModal.tsx` (surface live fund errors), `frontend/src/hooks.ts` (`useSettlementTx` maps a rejected fund to `TxPhase="failed"` with message).

**Interfaces:**
- Consumes: live `fundOffer` (rejects with `LedgerError` message on 409).
- Produces: on fund failure the modal shows `PHASE_TEXT.failed` + the ledger message; mock gains `setSimulateFailure(true)` so the failure path renders in `mock` mode too.

- [ ] **Step 1:** failing test (component or hook) — a rejected `fundOffer` drives `phase → "failed"`.
- [ ] **Step 2:** run, verify fail.
- [ ] **Step 3:** implement the error propagation in `useSettlementTx`/`SettlementModal`; add `simulateFailure` to the mock.
- [ ] **Step 4:** run unit test (pass) + **manual browser check** against the live stack:

```bash
./scripts/verify-live.sh --keep                 # node + seed
cd server && npm run dev &                       # BFF on :8090
cd frontend && VITE_LEDGER=live npm run dev      # SPA on :5173
```
Verify in-browser: Supplier creates+offers an invoice; Funder sees only disclosed offers and funds one (real settlement, `pending→signed→executed`); Auditor sees redacted history; a deliberately expired offer shows the `failed` state.

- [ ] **Step 5:** commit — `feat(fe): real fund error rendering + mock failure parity`.

---

## Phase 3 (stretch) — Real external-signing leg (CIP-0103 primitive)

### Task 15: Route funding through JSON API v2 interactive prepare → sign → execute

**Files:** Create `server/src/ledger/interactive.ts`; modify `server/src/routes/writes.ts` (fund uses prepare/execute); create `frontend/src/lib/wallet.ts` `LiveCantonProvider`; modify `getProvider()` to pick by `VITE_LEDGER`.

**Interfaces:**
- Produces: `prepareExecute(cmd)` on the BFF returns a prepared transaction; the (dev) signature is produced server-side with the party's key material exposed by the sandbox in dev mode, then `execute` commits — mapping the real `pending → signed → executed` lifecycle to genuine ledger steps rather than `setTimeout`.

- [ ] **Step 1:** confirm the v2 interactive-submission endpoints exist in this node (`/v2/interactive-submission/prepare` + `/execute`) via `GET /docs/openapi`; if absent, mark Phase 3 not-applicable in the RUNBOOK and stop.
- [ ] **Step 2:** implement `interactive.ts` (prepare → sign → execute); route fund through it.
- [ ] **Step 3:** frontend `LiveCantonProvider` calls the BFF prepare/execute and emits real phases.
- [ ] **Step 4:** verify a funded settlement flows through prepare/execute end-to-end.
- [ ] **Step 5:** commit — `feat: interactive prepare/sign/execute for the funding leg`.

---

## Docs — Task 16: Correct RUNBOOK + README real-vs-demo

**Files:** Modify `docs/RUNBOOK.md`, `README.md`.

- [ ] **Step 1:** replace RUNBOOK §3's incorrect `dpm sandbox --dar …` with the real config-driven invocation (`-c ledger/canton.conf --bootstrap ledger/bootstrap.canton`) and add a "Run against a real local ledger (BFF + SPA)" section referencing `scripts/verify-live.sh`.
- [ ] **Step 2:** update README's "What's built & verified" table: add rows for *E2E atomic DvP on a live node* and *SPA on live ledger (ledger-enforced privacy + real signing)*; keep the honest productionization list (now shorter — only the §9 items remain).
- [ ] **Step 3:** commit — `docs: correct sandbox usage; document live-ledger stack`.

---

## Self-review notes (author)

- **Spec coverage:** Goals 1–7 → Tasks 1–3 (node+seed+verify), 4–8 (real E2E), 9–14 (BFF+SPA+errors), 15 (stretch signing), 16 (docs). §9 gap list is explicitly *not* built. §4 disclosure flow → Tasks 6–7 with fallback gate. §5 auth → Task 4/10. §6 error handling → Tasks 9/14. §7 testing → per-task verifications + `verify-live.sh`.
- **Empirical unknowns (confirmed against the node during execution, not guessed):** JSON API config key (Task 1 Step 4b), ACS/submit request bodies (Task 2 Step 4 / Task 5 Step 3), daml audience claim key (Task 4), interactive-submission endpoints (Task 15 Step 1). Each has an explicit discovery + fallback step so no task is blocked on an assumption.
- **Type consistency:** frontend domain types (`Invoice`/`FactoringOffer`/`Settlement`/`Holding`/`Portfolio`) are the single source; BFF mappers and the live adapter reproduce those exact field names. Live adapter mirrors `mockLedger.ts` exports verbatim so the facade swap is total.
