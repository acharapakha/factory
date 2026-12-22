import assert from "node:assert/strict";
import { test } from "node:test";
import type { ClientPrincipal, RunPrincipal } from "@acharapakha/factory-contracts";
import type { ClientAuth } from "@acharapakha/factory-ports/client-auth";
import { clientAuthConformance } from "@acharapakha/factory-ports/client-auth/conformance";
import { FakeClientAuth } from "../src/index.ts";

const human: ClientPrincipal = {
  kind: "client",
  actor: { instanceId: "instance-1", actorId: "person-1", kind: "human" },
  principalScopeId: "person-scope",
  sessionId: "session-1",
  channel: "cli",
  origin: "human",
  verifiedOwnerChannel: true,
};

const delegated: ClientPrincipal = {
  kind: "client",
  actor: { instanceId: "instance-1", actorId: "delegate-1", kind: "connector", onBehalfOf: "person-1", via: "relay-1" },
  principalScopeId: "delegate-scope",
  sessionId: "session-2",
  origin: "connector",
  verifiedOwnerChannel: false,
};

const runOrigin: ClientPrincipal = {
  kind: "client",
  actor: { instanceId: "instance-1", actorId: "client-1", kind: "client", onBehalfOf: "run-1", via: "relay-1" },
  principalScopeId: "client-scope",
  sessionId: "session-3",
  origin: "run",
  verifiedOwnerChannel: false,
};

const samples = { human, delegated, runOrigin };
const now = () => 1_000;

clientAuthConformance<ClientPrincipal>(
  "fake client auth",
  (scenario) => {
    if (scenario === "unavailable") return new FakeClientAuth("unavailable", now);
    if (scenario === "expired") return new FakeClientAuth({ principal: human, expiresAt: now() }, now);
    return new FakeClientAuth({ principal: samples[scenario], expiresAt: now() + 1 }, now);
  },
  samples,
);

// Why: binding the client slot to contracts must refuse a valid principal from the run side.
test("client auth bound to the contracts client principal refuses a run principal", async () => {
  const run: RunPrincipal = {
    kind: "run",
    actor: { instanceId: "instance-1", actorId: "run-1", kind: "run" },
    principalScopeId: "run-scope",
  };
  const auth: ClientAuth<ClientPrincipal> = new FakeClientAuth({ principal: run, expiresAt: now() + 1 }, now);
  assert.deepEqual(await auth.authenticate(), { ok: false, error: "unauthenticated" });
});
