import { describe, expect, it } from "bun:test";
import { type ClientPrincipal, validateClientPrincipal } from "@acharapakha/factory-contracts";
import * as sdk from "@acharapakha/factory-contracts/sdk";

const human = {
  kind: "client",
  actor: { instanceId: "instance-1", actorId: "person-1", kind: "human" },
  principalScopeId: "person-scope",
  sessionId: "session-1",
  accountId: "account-1",
  clientId: "client-1",
  origin: "human",
  channel: "cli",
  verifiedOwnerChannel: true,
} as const satisfies ClientPrincipal;

const run = {
  kind: "run",
  actor: { instanceId: "instance-1", actorId: "run-1", kind: "run" },
  principalScopeId: "run-scope",
} as const;

// Why: a relay cannot attest the owner's authorship, even for a human actor.
// @ts-expect-error a verified owner channel requires an actor with no relay
const relayedOwner: ClientPrincipal = { ...human, actor: { ...human.actor, via: "relay-1" } };

const { channel: _channel, ...person } = human;
const chat = {
  ...person,
  actor: { instanceId: "instance-1", actorId: "chat-1", kind: "client", onBehalfOf: "person-1", via: "my-chats" },
  origin: "chat",
  verifiedOwnerChannel: false,
} as const satisfies ClientPrincipal;

const invalidPrincipals = [
  [
    "an unverified owner channel",
    "only verified authorship can name an owner channel",
    { ...human, verifiedOwnerChannel: false },
  ],
  ["missing owner channel", "verification must identify the channel", { ...human, channel: undefined }],
  ["unknown owner channel", "only supported channels can attest owner authorship", { ...human, channel: "other" }],
  ["run-origin owner authorship", "an intermediary cannot turn a run into an owner", { ...human, origin: "run" }],
  [
    "connector-origin owner authorship",
    "a connector origin cannot attest it is the owner",
    { ...human, origin: "connector" },
  ],
  [
    "a connector actor claiming verified owner authorship",
    "only a human actor can attest owner authorship",
    { ...human, actor: { ...human.actor, kind: "connector" } },
  ],
  [
    "delegated owner authorship",
    "delegation preserves the originating principal",
    { ...human, actor: { ...human.actor, onBehalfOf: "another-person" } },
  ],
  [
    "a run actor in a client principal",
    "the client port cannot authenticate a run identity",
    { ...human, actor: run.actor },
  ],
  ["an invalid account ID", "account binding requires an opaque ID", { ...human, accountId: "" }],
  ["an invalid client ID", "client binding requires an opaque ID", { ...human, clientId: "" }],
  ["an invalid stable scope", "command receipts need a valid authenticated key", { ...human, principalScopeId: "" }],
  ["extra principal fields", "authentication returns a closed identity shape", { ...human, permission: "owner" }],
  [
    "extra actor fields",
    "actor references carry only established provenance fields",
    { ...human, actor: { ...human.actor, extra: "metadata" } },
  ],
] satisfies readonly (readonly [string, string, unknown])[];

describe("principal", () => {
  it("refuses relayed owner authorship", () => {
    expect(validateClientPrincipal(relayedOwner)).toBe(false);
  });

  // Why: verified authorship is available to server handlers through the internal entry.
  it("accepts a verified human client principal with separate account and client IDs", () => {
    expect(validateClientPrincipal(human)).toBe(true);
    expect(Object.hasOwn(sdk, "validateClientPrincipal")).toBe(false);
  });

  // Why: the gateway binds run identity separately.
  it("refuses a run principal", () => {
    expect(validateClientPrincipal(run)).toBe(false);
  });

  // Why: a client can be authenticated before owner authorship has been verified.
  it("accepts a human session without a verified owner channel", () => {
    const { channel: _, ...session } = human;
    expect(validateClientPrincipal({ ...session, verifiedOwnerChannel: false })).toBe(true);
  });

  // Why: a record of a chat must name its login and whose authority it used, and can never pass for the owner's word.
  it("a chat is a client that acts for a person and never speaks as them", () => {
    expect(validateClientPrincipal(chat)).toBe(true);
    const { via: _via, ...unnamed } = chat.actor;
    const { onBehalfOf: _onBehalfOf, ...alone } = chat.actor;
    for (const wrong of [
      { ...chat, verifiedOwnerChannel: true, channel: "api" },
      { ...chat, channel: "api" },
      { ...chat, actor: human.actor },
      { ...chat, actor: unnamed },
      { ...chat, actor: alone },
    ])
      expect(validateClientPrincipal(wrong)).toBe(false);
  });

  for (const [name, why, value] of invalidPrincipals) {
    // Why: Each invalid identity must fail before any owner authority is granted.
    it(`refuses ${name} (${why})`, () => {
      expect(validateClientPrincipal(value)).toBe(false);
    });
  }
});
