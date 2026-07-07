import { describe, it, expect, beforeEach } from "vitest";
import jwt from "jsonwebtoken";
import { partyForRole, registryParty, reloadParties } from "./parties.js";
import { authHeaders } from "./auth/tokens.js";
import { config } from "./config.js";

describe("partyForRole (reads seeded parties.json)", () => {
  beforeEach(() => reloadParties());

  it("maps roles to the seeded parties (mirrors frontend ME)", () => {
    expect(partyForRole("supplier")).toMatch(/^Meridian::/);
    expect(partyForRole("funder")).toMatch(/^Blackpine::/);
    expect(partyForRole("auditor")).toMatch(/^Regulator::/);
    expect(registryParty()).toMatch(/^AegisRegistry::/);
  });
});

describe("authHeaders (production swap point)", () => {
  it("returns no header when unauthenticated (local sandbox)", () => {
    delete config.jwtSecret;
    expect(authHeaders(["Alice::1"])).toEqual({});
  });

  it("mints a verifiable Bearer JWT when a secret is set", () => {
    config.jwtSecret = "test-secret";
    const h = authHeaders(["Alice::1"], ["Bob::2"]);
    config.jwtSecret = undefined;
    const token = h.Authorization.replace("Bearer ", "");
    const claim = (jwt.verify(token, "test-secret") as any)["https://daml.com/ledger-api"];
    expect(claim.actAs).toEqual(["Alice::1"]);
    expect(claim.readAs).toEqual(["Bob::2"]);
    expect(claim.applicationId).toBe("aegisflow");
  });
});
