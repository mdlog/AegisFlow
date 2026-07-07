// Auth header construction for JSON Ledger API v2 calls.
//
// The local `dpm sandbox` runs UNAUTHENTICATED, so locally this returns no
// header — the acting party is carried in the request body's actAs/readAs.
// Setting AEGIS_JWT_SECRET flips on HMAC dev JWTs (the shape a Keycloak-fronted
// participant expects), making this the single production auth swap point.
import jwt from "jsonwebtoken";
import { config } from "../config.js";

export function authHeaders(actAs: string[], readAs: string[] = []): Record<string, string> {
  if (!config.jwtSecret) return {};
  const token = jwt.sign(
    { "https://daml.com/ledger-api": { actAs, readAs, applicationId: config.appId } },
    config.jwtSecret,
    { algorithm: "HS256", expiresIn: "1h" },
  );
  return { Authorization: `Bearer ${token}` };
}
