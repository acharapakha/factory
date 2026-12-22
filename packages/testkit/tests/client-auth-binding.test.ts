import assert from "node:assert/strict";
import { test } from "node:test";
import { type ClientPrincipal, validateClientPrincipal } from "@acharapakha/factory-contracts";
import type { ClientAuth } from "@acharapakha/factory-ports/client-auth";
import { clientAuthConformance } from "@acharapakha/factory-ports/client-auth/conformance";
import { FakeClientAuth } from "../src/index.ts";

const human: ClientPrincipal = {
  kind: "client",
  actor: { instanceId: "instance-1", actorId: "person-1", kind: "human" },
  principalScopeId: "person-scope",
  sessionId: "session-1",
  accountId: "account-1",
  clientId: "client-1",
  channel: "cli",
  origin: "human",
  verifiedOwnerChannel: true,
};

const delegated: ClientPrincipal = {
  kind: "client",
  actor: { instanceId: "instance-1", actorId: "delegate-1", kind: "connector", onBehalfOf: "person-1", via: "relay-1" },
  principalScopeId: "delegate-scope",
  sessionId: "session-2",
  accountId: "account-2",
  clientId: "client-2",
  origin: "connector",
  verifiedOwnerChannel: false,
};

const runOrigin: ClientPrincipal = {
  kind: "client",
  actor: { instanceId: "instance-1", actorId: "client-3", kind: "client", onBehalfOf: "run-1", via: "relay-1" },
  principalScopeId: "client-scope",
  sessionId: "session-3",
  accountId: "account-3",
  clientId: "client-3",
  origin: "run",
  verifiedOwnerChannel: false,
};

const samples = { human, delegated, runOrigin };
const now = () => 1_000;

for (const [name, clock] of [
  ["negative infinity", () => -Infinity],
  ["positive infinity", () => Infinity],
  ["NaN", () => NaN],
  [
    "a throw",
    () => {
      throw new Error("clock failed");
    },
  ],
] as const) {
  test(`client auth reports an unavailable clock on ${name}`, async () => {
    const auth = new FakeClientAuth({ principal: human, expiresAt: now() + 1 }, clock);
    assert.deepEqual(await auth.authenticate(), { ok: false, error: "unavailable" });
  });
}

for (const [name, login] of [
  ["missing", undefined],
  ["revoked", { principal: human, expiresAt: now() + 1, revoked: true }],
] as const) {
  test(`client auth refuses a ${name} login`, async () => {
    const auth = new FakeClientAuth(login, now);
    assert.deepEqual(await auth.authenticate(), { ok: false, error: "unauthenticated" });
  });
}

clientAuthConformance<ClientPrincipal>(
  "fake client auth",
  (scenario, { now, expiresAt }) => {
    switch (scenario) {
      case "unavailable":
        return new FakeClientAuth("unavailable", now);
      case "missing":
        return new FakeClientAuth(undefined, now);
      case "revoked":
        return new FakeClientAuth({ principal: human, expiresAt, revoked: true }, now);
      case "invalidRecord":
        return new FakeClientAuth({ principal: { ...human, accountId: "" }, expiresAt }, now);
      case "expired":
        return new FakeClientAuth({ principal: human, expiresAt }, now);
      default:
        return new FakeClientAuth({ principal: samples[scenario], expiresAt }, now);
    }
  },
  samples,
  validateClientPrincipal,
);

// Why: the client port must refuse a run actor even when the remaining client fields are valid.
test("client auth bound to the contracts client principal refuses a run actor", async () => {
  const run = { ...human, actor: { instanceId: "instance-1", actorId: "run-1", kind: "run" } };
  const auth: ClientAuth<ClientPrincipal> = new FakeClientAuth({ principal: run, expiresAt: now() + 1 }, now);
  assert.deepEqual(await auth.authenticate(), { ok: false, error: "unauthenticated" });
});
