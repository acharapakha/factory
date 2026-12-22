import assert from "node:assert/strict";
import { test } from "node:test";
import { type ClientPrincipal, type Principal, validatePrincipal } from "@acharapakha/factory-contracts";
import * as sdk from "@acharapakha/factory-contracts/sdk";

const human = {
  kind: "client",
  actor: { instanceId: "instance-1", actorId: "person-1", kind: "human" },
  principalScopeId: "person-scope",
  sessionId: "session-1",
  origin: "human",
  channel: "cli",
  verifiedOwnerChannel: true,
} as const satisfies ClientPrincipal;

const run = {
  kind: "run",
  actor: { instanceId: "instance-1", actorId: "run-1", kind: "run" },
  principalScopeId: "run-scope",
} as const satisfies Principal;

// Why: verified authorship is available to server handlers through the internal entry.
test("accepts a verified human client principal at the contracts root", () => {
  assert.equal(validatePrincipal(human), true);
  assert.equal(Object.hasOwn(sdk, "validatePrincipal"), false);
});

// Why: the authenticated run has a distinct identity and no client session.
test("accepts a run principal", () => {
  assert.equal(validatePrincipal(run), true);
});

// Why: a client can be authenticated before owner authorship has been verified.
test("accepts a human session without a verified owner channel", () => {
  const { channel: _, ...session } = human;
  assert.equal(validatePrincipal({ ...session, verifiedOwnerChannel: false }), true);
});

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
    "delegated owner authorship",
    "delegation preserves the originating principal",
    { ...human, actor: { ...human.actor, onBehalfOf: "another-person" } },
  ],
  [
    "a run actor in a client principal",
    "the client port cannot authenticate a run identity",
    { ...human, actor: run.actor },
  ],
  ["a human actor in a run principal", "run admission cannot carry a human identity", { ...run, actor: human.actor }],
  [
    "client session data in a run principal",
    "run identity never carries an owner session",
    { ...run, sessionId: human.sessionId },
  ],
  ["an invalid stable scope", "command receipts need a valid authenticated key", { ...human, principalScopeId: "" }],
  ["extra principal fields", "authentication returns a closed identity shape", { ...human, permission: "owner" }],
  [
    "extra actor fields",
    "actor references carry only established provenance fields",
    { ...human, actor: { ...human.actor, extra: "metadata" } },
  ],
] satisfies readonly (readonly [string, string, unknown])[];

for (const [name, why, value] of invalidPrincipals) {
  test(`refuses ${name} (${why})`, () => {
    assert.equal(validatePrincipal(value), false);
  });
}
