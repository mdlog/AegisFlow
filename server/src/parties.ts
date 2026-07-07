// Role -> Party resolution, read from the seed's parties.json. This is the
// BFF's real "identity" concern locally: which on-ledger party a given role
// acts and reads as. In production this is replaced by Keycloak-issued tokens
// carrying the party; the mapping below (mirroring the frontend's ME record)
// stays the same.
import { readFileSync } from "node:fs";
import { config } from "./config.js";

export type Role = "supplier" | "funder" | "auditor";

export interface PartyMap {
  registry: string;
  meridian: string;
  volta: string;
  aero: string;
  hansa: string;
  blackpine: string;
  kestrel: string;
  aurora: string;
  regulator: string;
}

let cached: PartyMap | null = null;

/** Load (and cache) the seeded party map. Throws if the seed hasn't run. */
export function parties(): PartyMap {
  if (!cached) {
    cached = JSON.parse(readFileSync(config.partiesPath, "utf8")) as PartyMap;
  }
  return cached;
}

/** Clear the cache (tests / re-seed). */
export function reloadParties(): void {
  cached = null;
}

/** The party a role acts/reads as (mirrors frontend mockLedger `ME`). */
export function partyForRole(role: Role): string {
  const p = parties();
  switch (role) {
    case "supplier":
      return p.meridian;
    case "funder":
      return p.blackpine;
    case "auditor":
      return p.regulator;
  }
}

/** The registry / platform-operator party (cETH admin, settlement executor). */
export function registryParty(): string {
  return parties().registry;
}
