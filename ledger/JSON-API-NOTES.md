# JSON Ledger API v2 — confirmed facts (Canton 3.5.6, `dpm sandbox`)

Verified empirically against a running node on 2026-07-08. These are the exact
shapes the BFF (`server/`) uses — no guessing.

## Boot

`dpm sandbox` (Canton 3.5.6) already stands up a participant named `sandbox`
with the synchronizer connected. **No custom `canton.conf` or bootstrap is
needed** — use the built-in convenience flags:

```bash
dpm sandbox --dar <path/to/aegisflow-1.0.0.dar> \
  --ledger-api-port 6865 --admin-api-port 6866 --json-api-port 7575 \
  --canton-port-file /tmp/aegis-node/ports.json \
  --log-file-name /tmp/aegis-node/log/canton.log --no-tty
```

- Readiness: stdout prints `Canton sandbox is ready.` and `--canton-port-file`
  is written (`{"sandbox":{"ledgerApi":6865,"adminApi":6866,"jsonApi":7575}}`).
- Startup ~30–60 s (JVM). Storage is in-memory (no db files; state is lost on
  restart → always re-seed after a boot).
- `--dar` uploads the DAR **and its bundled dependencies** (splice-api-token-*,
  daml-prim/stdlib) — after boot, `GET /v2/packages` lists 39 package ids.

## Auth

The default sandbox is **unauthenticated** — no `Authorization` header needed.
Requests specify the acting/reading party directly. Selective-disclosure
*visibility* is still ledger-enforced (you only see contracts disclosed to the
party you read as); token-based *actAs* enforcement is a production concern
(Keycloak), stubbed by the BFF's dev-JWT minter and not required locally.

## Endpoints used

### `GET /v2/version` → `{"version":"3.5.6", ...}`  (health check)

### `GET /v2/state/ledger-end` → `{"offset": <int>}`
Required before an ACS query (supplies `activeAtOffset`).

### `POST /v2/state/active-contracts`  (query the ACS)
Empty `filtersByParty` is rejected. Use `filtersForAnyParty` for an admin-wide
read; set `includeCreatedEventBlob:true` to obtain disclosure blobs.

```json
{
  "filter": {
    "filtersForAnyParty": {
      "cumulative": [
        { "identifierFilter": { "WildcardFilter": { "value": { "includeCreatedEventBlob": true } } } }
      ]
    }
  },
  "verbose": true,
  "activeAtOffset": 10
}
```
Per-party read: use `"filtersByParty": { "<partyId>": { ... } }` instead — the
result is scoped to what that party may see (this is how role-scoping works).
Returns `[]` when empty (HTTP 200).

### `POST /v2/commands/submit-and-wait-for-transaction`  (create / exercise)
```json
{
  "commands": {
    "commandId": "<unique>",
    "actAs": ["<partyId>"],
    "readAs": [],
    "userId": "aegisflow",
    "commands": [
      { "CreateCommand":   { "templateId": "<t>", "createArguments": { } } },
      { "ExerciseCommand": { "templateId": "<t>", "contractId": "<cid>", "choice": "<C>", "choiceArgument": { } } }
    ],
    "disclosedContracts": [
      { "templateId": "<t>", "contractId": "<cid>", "createdEventBlob": "<base64>" }
    ]
  }
}
```
`Command` is a tagged union: `CreateCommand | ExerciseCommand |
CreateAndExerciseCommand | ExerciseByKeyCommand`. `DisclosedContract` requires a
non-empty `createdEventBlob` (obtained from an ACS query with
`includeCreatedEventBlob:true`); `templateId`/`contractId` are optional
validation hints. `templateId` accepts the package-name reference format
(`<pkg>:<Module>:<Entity>`); resolve exact ids from ACS results at runtime.

### `POST /v2/parties` → allocate a party
```json
{ "partyIdHint": "Meridian" }
```

## Errors
Non-2xx bodies are `{"code":"INVALID_ARGUMENT","cause":"…","traceId":"…"}`.
The BFF maps `code` → HTTP status (see `server/src/errors.ts`).
