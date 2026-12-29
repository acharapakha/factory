import { type ClientPrincipal, validateClientPrincipal } from "@acharapakha/factory-contracts";
import { clientAuthConformance } from "@acharapakha/factory-ports/client-auth/conformance";
import { FakeClientAuth } from "@acharapakha/factory-testkit";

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

const { channel: _, ...humanSession } = human;
const unverifiedHuman = { ...humanSession, verifiedOwnerChannel: false } satisfies ClientPrincipal;
const relayedHuman = {
  ...unverifiedHuman,
  actor: { ...unverifiedHuman.actor, via: "relay-1" },
} satisfies ClientPrincipal;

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

const samples = { human, unverifiedHuman, relayedHuman, delegated, runOrigin };

clientAuthConformance<ClientPrincipal>(
  "fake client auth",
  (scenario, { now, expiresAt, token, requestToken }) => {
    const login = { expiresAt, token, requestToken };
    switch (scenario) {
      case "unavailable":
        return new FakeClientAuth("unavailable", now);
      case "missing":
        return new FakeClientAuth(undefined, now);
      case "revoked":
        return new FakeClientAuth({ ...login, principal: human, revoked: true }, now);
      case "invalidRecord": {
        const run = { ...human, actor: { instanceId: "instance-1", actorId: "run-1", kind: "run" } };
        return new FakeClientAuth({ ...login, principal: run }, now);
      }
      case "invalidToken":
        return new FakeClientAuth({ ...login, principal: human }, now);
      default:
        return new FakeClientAuth({ ...login, principal: samples[scenario] }, now);
    }
  },
  samples,
  validateClientPrincipal,
);
