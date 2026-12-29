import { describe, expect, it } from "bun:test";
import { createHash } from "node:crypto";
import { bindClientAuth } from "@acharapakha/factory-connectors/client-auth-file";
import { type ClientPrincipal, validateClientPrincipal } from "@acharapakha/factory-contracts";
import { clientAuthConformance } from "@acharapakha/factory-ports/client-auth/conformance";

const actor = { kind: "human", instanceId: "instance", actorId: "owner" } as const;
const session = {
  kind: "client",
  actor,
  principalScopeId: "owner",
  accountId: "owner",
  clientId: "phone",
  sessionId: "session",
  origin: "human",
} as const;
const human = { ...session, verifiedOwnerChannel: true, channel: "api" } as const;
const unverifiedHuman = { ...session, verifiedOwnerChannel: false } as const;
const relayedHuman = { ...unverifiedHuman, actor: { ...actor, via: "relay" } };
const delegated = {
  ...unverifiedHuman,
  origin: "connector",
  actor: { ...actor, kind: "connector", actorId: "service", onBehalfOf: "owner", via: "relay" },
} as const;
const runOrigin = {
  ...delegated,
  origin: "run",
  actor: { ...delegated.actor, kind: "client", onBehalfOf: "run" },
} as const;
const samples = { human, unverifiedHuman, relayedHuman, delegated, runOrigin };

describe("auth", () => {
  clientAuthConformance<ClientPrincipal>(
    "client-auth-file",
    (scenario, { now, expiresAt, token, requestToken }) => {
      const digest = createHash("sha256").update(token).digest("hex");
      return bindClientAuth(async () => {
        if (scenario === "unavailable") throw new Error("offline");
        if (scenario === "missing") return [];
        const principal =
          scenario === "invalidRecord"
            ? { ...human, actor: relayedHuman.actor }
            : scenario === "invalidToken" || scenario === "revoked"
              ? human
              : samples[scenario];
        return [{ digest, expiresAt, revoked: scenario === "revoked", principal }];
      }, now)(requestToken);
    },
    samples,
    validateClientPrincipal,
  );

  // A deadline cannot turn a slow read into either a grant or a definitive refusal.
  it("aborting an outstanding store read reports unavailable", async () => {
    const controller = new AbortController();
    const auth = bindClientAuth(() => new Promise<never>(() => {}))("synthetic", controller.signal);
    const pending = auth.authenticate();
    controller.abort();
    expect(await pending).toStrictEqual({ ok: false, error: "unavailable" });
  }, 2000);

  // Hex decoding alone silently discards trailing junk after a matching digest.
  it("a malformed digest makes authentication unavailable", async () => {
    const digest = createHash("sha256").update("synthetic").digest("hex");
    const record = { digest: `${digest}!`, issuedAt: 1, expiresAt: 3, revoked: false, principal: human };
    const auth = bindClientAuth(
      async () => [record],
      () => 2,
    );
    expect(await auth("synthetic").authenticate()).toStrictEqual({ ok: false, error: "unavailable" });
  });
});
