import assert from "node:assert/strict";
import { test } from "node:test";
import type { Ref } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import type { Instant } from "@acharapakha/factory-contracts/kernel";
import {
  checkSettingsWrite,
  isProtectedPathAddition,
  issueChallenge,
  type ProjectChange,
  projectChangeId,
  projectChangeSubject,
  STEP_UP_TTL_MS,
  stepUpTransition,
  verifiedProjectChange,
} from "../src/index.ts";
import { CLEAN } from "./fixtures.ts";

const projectId: Ref["projectId"] = JSON.parse('"12345678-1234-1234-1234-123456789abc"');
const source = (kind: string, id: string, revision: string): Ref => ({
  kind,
  id,
  revision,
  projectId,
  digest: digest(id),
  labels: CLEAN,
  provenanceRef: "project-setup",
  schemaId:
    kind === "settings_snapshot" ? "urn:factory:settings:SettingsSnapshot:1" : "urn:factory:settings:SettingsPatch:1",
});
const owner = source("settings_user", "owner", "2");
const project = source("settings_project", projectId, "10");
const principal = {
  kind: "client",
  principalScopeId: "owner",
  accountId: "owner",
  clientId: "device",
  sessionId: "login",
  origin: "human",
  verifiedOwnerChannel: true,
  channel: "cli",
  actor: { instanceId: "factory", kind: "human", actorId: "owner" },
} as const;
const change = {
  projectId,
  principal,
  projectVersion: 3,
  commandId: "command",
  expectedRevision: 10,
  setupDigest: digest("setup"),
  snapshotRef: source("settings_snapshot", "snapshot", "12"),
  layerRevisionRefs: [owner, project],
  operation: "add_protected_path",
  path: "tools/publish/**",
  prior: ["z", "a"],
  effective: ["a", "z", ".github/**"],
} as const satisfies ProjectChange;

function hash(input: ProjectChange) {
  const subject = projectChangeSubject(input);
  assert.ok(subject);
  return digest(JSON.parse(JSON.stringify(subject)));
}

const at = (ms: number): Instant => JSON.parse(String(ms));
const expected = hash(change);
function verified(
  method: "totp" | "yes" | "recovery",
  approvalId = projectChangeId(projectId),
  aggregateDigest = expected,
) {
  const binding = { challengeId: "challenge", approvalId, aggregateDigest };
  const issued = issueChallenge({ ...binding, issuedAt: at(0) });
  const result = stepUpTransition(issued, {
    type: "proof_received",
    scopeKind: "gate",
    at: at(10),
    proof: method === "totp" ? { ...binding, method, timeStep: 1 } : { ...binding, method },
  });
  assert.ok(result.ok);
  return result.value.state;
}

test("the project patch keeps earlier additions without copying inherited rules", () => {
  const subject = projectChangeSubject(change);
  assert.ok(subject?.operation === "add_protected_path");
  assert.deepEqual(subject.patch, { "policy.protected_paths": ["a", change.path, "z"] });
  assert.equal(hash({ ...change, prior: ["a", "z"] }), expected);
  const stepUp = verified("totp");
  const command = {
    layer: "project",
    scopeId: projectId,
    commandId: subject.commandId,
    expectedRevision: subject.expectedRevision,
    patch: subject.patch,
    stepUpProof: stepUp.challenge.challengeId,
  } as const;
  const context = {
    prior: { "policy.protected_paths": [...change.prior] },
    below: {},
    baseline: {},
    writeDigest: expected,
    now: at(10),
  };
  assert.deepEqual(checkSettingsWrite(command, { ...context, stepUp }), []);
  assert.deepEqual(checkSettingsWrite(command, context), [{ rule: "step_up_invalid" }]);
});

test("only a new plain path or a trailing subtree is accepted, including after folding", () => {
  assert.ok(projectChangeSubject({ ...change, path: "docs/a file.md" }));
  for (const path of [
    "",
    "/root",
    "C:/file",
    "./a",
    "a/../b",
    "a//b",
    "a/",
    "a\\b",
    "a\nfile",
    "a\u0085b",
    "a\u202eb",
    " a",
    "a ",
    "**",
    "*.ts",
    "a/**/b",
    "x?",
    "[ab]",
    "{x,y}",
    "!(x)",
    "@(x)",
    "a/＊＊",
    "．．/b",
    "a／b",
    "a",
    ".github/**",
    ".GITHUB/**",
  ])
    assert.equal(projectChangeSubject({ ...change, path }), undefined, JSON.stringify(path));
});

test("the effective diff must tighten just the requested path and keep every prior rule", () => {
  const delta = {
    path: { key: "policy.protected_paths" },
    direction: "tighten",
    previous: change.effective,
    next: [change.path, ...change.effective],
  };
  assert.ok(isProtectedPathAddition(change.path, [delta]));
  for (const changes of [
    [],
    [delta, delta],
    [{ ...delta, direction: "mixed" }],
    [{ ...delta, path: { key: "policy.hard_deny" } }],
    [{ ...delta, next: [change.path] }],
    [{ ...delta, next: [...delta.next, "other"] }],
    [{ ...delta, next: change.effective }],
  ])
    assert.equal(isProtectedPathAddition(change.path, changes), false);
});

test("a proof follows one project change, login and set of pinned inputs", () => {
  const proof = verified("totp");
  const archive = { ...change, operation: "archive" } as const;
  const subject = projectChangeSubject(archive);
  assert.ok(subject?.operation === "archive" && subject.lifecycle === "archived" && !("patch" in subject));
  for (const input of [
    archive,
    { ...change, path: "other" },
    { ...change, commandId: "other" },
    { ...change, projectVersion: 4 },
    { ...change, principal: { ...principal, sessionId: "renewed" } },
    { ...change, principal: { ...principal, principalScopeId: "other" } },
    { ...change, principal: { ...principal, actor: { ...principal.actor, instanceId: "other" } } },
    { ...change, setupDigest: digest("other") },
    { ...change, snapshotRef: { ...change.snapshotRef, revision: "13" } },
    { ...change, layerRevisionRefs: [{ ...owner, digest: digest("other") }, project] },
    { ...change, layerRevisionRefs: [source("settings_machine", "host", "1"), owner, project] },
    { ...change, expectedRevision: 11, layerRevisionRefs: [owner, { ...project, revision: "11" }] },
  ])
    assert.equal(verifiedProjectChange(projectId, hash(input), proof, at(10)), false);
  assert.ok(verifiedProjectChange(projectId, hash(archive), verified("totp", undefined, hash(archive)), at(10)));
});

test("an unverified login or inconsistent layer pins cannot produce a preview", () => {
  const { channel, ...login } = principal;
  assert.equal(projectChangeSubject({ ...change, principal: { ...login, verifiedOwnerChannel: false } }), undefined);
  assert.equal(projectChangeSubject({ ...change, expectedRevision: 9 }), undefined);
  for (const layerRevisionRefs of [[project], [owner, project, project], [{ ...owner, id: "" }, project]])
    assert.equal(projectChangeSubject({ ...change, layerRevisionRefs }), undefined);
});

test("only a live TOTP for the configuration subject counts, even with the right digest", () => {
  const totp = verified("totp");
  assert.ok(verifiedProjectChange(projectId, expected, totp, at(STEP_UP_TTL_MS - 1)));
  for (const proof of [undefined, verified("yes"), verified("recovery"), verified("totp", "approval")])
    assert.equal(verifiedProjectChange(projectId, expected, proof, at(10)), false);
  assert.equal(verifiedProjectChange("other", expected, totp, at(10)), false);
  assert.equal(verifiedProjectChange(projectId, expected, totp, at(9)), false);
  assert.equal(verifiedProjectChange(projectId, expected, totp, at(STEP_UP_TTL_MS)), false);
});

test("even with proof an ordinary write cannot remove the question deny", () => {
  const prior = { "policy.hard_deny": ["tool:pipeline_ask", "other"] };
  const given = { ...change, operation: "allow_questions", prior: prior["policy.hard_deny"] } as const;
  const input = { ...given, removals: ["tool:pipeline_ask"] };
  assert.equal(projectChangeSubject({ ...input, prior: ["other"] }), undefined);
  // The command is for questions and skills. It never lifts another protection.
  for (const removals of [[], ["other"], ["tool:pipeline_ask", "other"], ["skill:absent"]])
    assert.equal(projectChangeSubject({ ...given, removals }), undefined);
  const subject = projectChangeSubject(input);
  assert.ok(subject?.operation === "allow_questions");
  const stepUp = verified("totp");
  const result = checkSettingsWrite(
    {
      layer: "project",
      scopeId: projectId,
      commandId: subject.commandId,
      expectedRevision: subject.expectedRevision,
      patch: subject.patch,
      stepUpProof: stepUp.challenge.challengeId,
    },
    { prior, below: {}, baseline: {}, writeDigest: expected, now: at(10), stepUp },
  );
  assert.deepEqual(result, [{ rule: "deny_entry_dropped", key: "policy.hard_deny", entries: ["tool:pipeline_ask"] }]);
});
