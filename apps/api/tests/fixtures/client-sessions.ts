import type { ClientPrincipal } from "@acharapakha/factory-contracts";
import type { ClientAuth } from "@acharapakha/factory-ports/client-auth";

export function principal(id: string): ClientPrincipal {
  return {
    kind: "client",
    actor: { kind: "human", instanceId: "instance-1", actorId: id },
    principalScopeId: id,
    sessionId: `session-${id}`,
    accountId: id,
    clientId: `client-${id}`,
    origin: "human",
    verifiedOwnerChannel: true,
    channel: "api",
  };
}

/** What `login create <device> --chats` makes of this owner. */
export function chatOf(owner: ClientPrincipal): ClientPrincipal {
  const { instanceId, actorId } = owner.actor;
  return {
    kind: "client",
    actor: { kind: "client", instanceId, actorId: `chat-of-${actorId}`, onBehalfOf: actorId, via: "my-chats" },
    principalScopeId: `chat-of-${actorId}`,
    sessionId: "chat-session",
    accountId: owner.accountId,
    clientId: `chat-of-${actorId}`,
    origin: "chat",
    verifiedOwnerChannel: false,
  };
}

export function sessions() {
  type Login = { readonly actorId: string; readonly expiresAt: number; readonly revoked?: boolean };
  const logins = new Map<string, Login>([
    ["synthetic-alice", { actorId: "alice", expiresAt: 20 }],
    ["synthetic-bob", { actorId: "bob", expiresAt: 20 }],
    ["synthetic-expired", { actorId: "alice", expiresAt: 10 }],
    ["synthetic-revoked", { actorId: "alice", expiresAt: 20, revoked: true }],
  ]);
  let checks = 0;
  const calls: unknown[] = [];
  const owners = new Map([
    ["resource-1", "alice"],
    ["resource-2", "bob"],
  ]);
  process.on("message", (message) => {
    if (message === "observed") process.send?.({ checks, calls });
  });

  function clientAuth(credential: string): ClientAuth<ClientPrincipal> {
    return {
      async authenticate() {
        checks++;
        switch (credential) {
          case "synthetic-throw":
            throw new Error(credential);
          case "synthetic-down":
            return { ok: false, error: "unavailable" };
          case "synthetic-timeout":
            return new Promise<never>(() => {});
          case "synthetic-malformed": {
            const value = { ...principal("alice"), credential };
            return { ok: true, value };
          }
          case "synthetic-echo":
            return { ok: true, value: { ...principal("alice"), sessionId: `session-${credential}` } };
          case "synthetic-echo-actor": {
            const value = principal("alice");
            return { ok: true, value: { ...value, actor: { ...value.actor, instanceId: `instance-${credential}` } } };
          }
          case "synthetic-unknown-failure":
            return JSON.parse('{"ok":false,"error":"store_crashed"}');
          case "synthetic-no-outcome":
            return JSON.parse("{}");
        }
        const login = logins.get(credential);
        if (!login || login.revoked || login.expiresAt <= 10) return { ok: false, error: "unauthenticated" };
        return { ok: true, value: principal(login.actorId) };
      },
    };
  }

  return {
    clientAuth,
    retire(...args: [ClientPrincipal, unknown, Readonly<Record<string, string>>]) {
      calls.push(args);
      const [caller, , params] = args;
      if (params.projectId !== "project-1" || owners.get(params.resourceId ?? "") !== caller.actor.actorId) return;
      return caller;
    },
  };
}
