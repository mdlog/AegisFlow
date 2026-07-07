// BFF configuration. Local dev talks to the unauthenticated `dpm sandbox` node,
// so no token is minted; setting AEGIS_JWT_SECRET turns on Bearer auth for a
// production (Keycloak-style) participant without any other change.
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));

export const config = {
  /** JSON Ledger API v2 base URL (Canton participant). */
  jsonApiUrl: process.env.AEGIS_JSON_API ?? "http://localhost:7575",
  /** Ledger application/user id used on command submission. */
  appId: process.env.AEGIS_APP_ID ?? "aegisflow",
  /** Path to the seed's party map (role/name -> partyId). */
  partiesPath: process.env.AEGIS_PARTIES ?? resolve(here, "../../ledger/parties.json"),
  /** When set, the BFF signs HMAC dev JWTs (production swap point). Unset locally. */
  jwtSecret: process.env.AEGIS_JWT_SECRET,
  /** Port the BFF listens on. */
  port: Number(process.env.AEGIS_BFF_PORT ?? 8090),
};
