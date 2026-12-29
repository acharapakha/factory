import assert from "node:assert/strict";
import { test } from "node:test";
import { type Ref, validateProjectId } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { checkedProjectChange, confirmProjectChange, type ProjectChange } from "../src/api/index.ts";

function id(value: string) {
  assert.ok(validateProjectId(value));
  return value;
}
const projectId = id("12345678-1234-1234-1234-123456789abc");
const instance = id("00000000-0000-4000-8000-000000000000");
const ref = (kind: string, id: string): Ref => ({
  kind,
  projectId,
  id,
  revision: "3",
  digest: digest(id),
  schemaId: "urn:factory:settings:SettingsPatch:1",
  labels: { untrusted: false, sensitive: false, uSources: [], sSources: [] },
  provenanceRef: "project-setup",
});
const principal = {
  kind: "client",
  actor: { instanceId: "local", kind: "human", actorId: "owner" },
  principalScopeId: "owner",
  clientId: "desk",
  accountId: "owner",
  sessionId: "login",
  origin: "human",
  verifiedOwnerChannel: true,
  channel: "cli",
} as const;
const change = {
  principal,
  projectId,
  projectVersion: 7,
  commandId: "change-1",
  expectedRevision: 3,
  setupDigest: digest("setup"),
  snapshotRef: { ...ref("settings_snapshot", "snapshot"), schemaId: "urn:factory:settings:SettingsSnapshot:1" },
  layerRevisionRefs: [ref("settings_user", "owner"), ref("settings_project", projectId)],
  operation: "add_protected_path",
  path: "tools/publish/**",
  prior: ["z"],
  effective: [".github/**", "z"],
} as const satisfies ProjectChange;

function terminal({ approvalCode = true, code = "012345", delay = 1, approval = false, missing = "" } = {}) {
  let text = "";
  let verified = false;
  const host: Parameters<typeof confirmProjectChange>[1] = {
    approvalCode,
    async ownerScope(caller, name) {
      assert.deepEqual(caller, principal);
      if (name === missing) return undefined;
      assert.ok(name === "_instance" || name === projectId);
      return { projectId: name === "_instance" ? instance : projectId };
    },
    async stepUp(owner) {
      assert.equal(owner.projectId, instance);
      let expected = "";
      return {
        sampledAt: () => (verified ? 100 + delay : 100),
        async challenge(id, hash, session) {
          assert.equal(id, `project-change:${projectId}`);
          assert.equal(session, principal.sessionId);
          expected = hash;
          return { ok: true, value: "challenge" };
        },
        async verify(challengeId, answer, aggregateDigest) {
          assert.equal(answer, approvalCode ? "012345" : "yes");
          assert.ok(text.includes(change.commandId));
          assert.equal(aggregateDigest, expected);
          verified = true;
          const approvalId = approval ? "approval" : `project-change:${projectId}`;
          if (!approvalCode) return { ok: true, value: { approvalId, aggregateDigest, challengeId, method: "yes" } };
          return { ok: true, value: { approvalId, aggregateDigest, challengeId, method: "totp", timeStep: 0 } };
        },
      };
    },
    async readAnswer(preview) {
      text = preview;
      return code;
    },
  };
  return { host, preview: () => text };
}

test("a plain yes covers only the displayed addition and the same login", async () => {
  const { host, preview } = terminal({ approvalCode: false, code: "yes" });
  const result = await confirmProjectChange(change, host);
  assert.ok(result.ok);
  const proof = result.value;
  assert.equal(checkedProjectChange(change, proof, proof.verifiedAt, true), undefined);
  const checked = checkedProjectChange(change, proof, proof.verifiedAt, false);
  assert.ok(checked?.subject.operation === "add_protected_path");
  assert.deepEqual(checked.subject.patch, { "policy.protected_paths": [change.path, "z"] });
  assert.equal(checked.subjectDigest, proof.challenge.aggregateDigest);
  assert.ok(preview().includes(`Add "${change.path}" to policy.protected_paths for ${projectId}`));
  assert.match(preview(), /cannot be undone.*\nProject revision 3 → 4\nCommand change-1/);
  const renewed = { ...principal, sessionId: "another" };
  for (const other of [
    { ...change, principal: renewed },
    { ...change, path: "other" },
  ])
    assert.equal(checkedProjectChange(other, proof, proof.verifiedAt, false), undefined);
  assert.equal(checkedProjectChange(change, proof, proof.challenge.expiresAt, false), undefined);
});

test("archive shows the project version and proves the final lifecycle", async () => {
  const { host, preview } = terminal();
  const archive = { ...change, operation: "archive" } as const;
  const answer = await confirmProjectChange(archive, host);
  assert.ok(answer.ok);
  assert.ok(preview().includes(`Archive ${projectId} permanently`));
  assert.match(preview(), /Project version 7 → 8/);
  const { verifiedAt } = answer.value;
  const subject = checkedProjectChange(archive, answer.value, verifiedAt)?.subject;
  assert.ok(subject?.operation === "archive" && subject.lifecycle === "archived");
  assert.equal(checkedProjectChange(change, answer.value, verifiedAt), undefined);
});

test("both grants are needed before the prompt, which accepts only six digits", async () => {
  for (const missing of ["_instance", projectId]) {
    const { host, preview } = terminal({ missing });
    assert.deepEqual(await confirmProjectChange(change, host), { ok: false, error: "not_owner" });
    assert.equal(preview(), "");
  }
  for (const code of ["yes", "recovery-code", "12345", "1234567"])
    assert.deepEqual(await confirmProjectChange(change, terminal({ code }).host), {
      ok: false,
      error: "invalid_input",
    });
});

test("an approval answer or a five-minute wait cannot confirm the preview", async () => {
  for (const options of [{ approval: true }, { delay: 300_000 }])
    assert.equal((await confirmProjectChange(change, terminal(options).host)).ok, false);
});

test("allowing questions binds the exact removal to its setup, login, command and revision", async () => {
  const { host, preview } = terminal();
  const prior = ["first", "skill:tdd", "tool:pipeline_ask"];
  const allow = {
    ...change,
    operation: "allow_questions",
    prior,
    removals: ["skill:tdd", "tool:pipeline_ask"],
  } as const;
  const result = await confirmProjectChange(allow, host);
  assert.ok(result.ok);
  assert.match(preview(), /: skill:tdd, tool:pipeline_ask\. .*Open tickets.*without.*\nProject revision 3 → 4/);
  const proof = result.value;
  const checked = (input: ProjectChange) => checkedProjectChange(input, proof, proof.verifiedAt)?.subject;
  const subject = checked(allow);
  assert.ok(subject?.operation === "allow_questions");
  assert.deepEqual(subject.patch, { "policy.hard_deny": ["first"] });
  for (const other of [
    change,
    { ...allow, prior: ["skill:tdd", "tool:pipeline_ask"] },
    { ...allow, removals: ["tool:pipeline_ask"] },
    { ...allow, commandId: "other" },
    { ...allow, setupDigest: digest("other") },
    { ...allow, principal: { ...principal, sessionId: "other" } },
    { ...allow, expectedRevision: 4 },
  ])
    assert.equal(checked(other), undefined);
  for (const code of ["yes", "recovery-code", ""])
    assert.equal((await confirmProjectChange(allow, terminal({ code }).host)).ok, false);
  assert.equal(checkedProjectChange(allow, proof, proof.challenge.expiresAt), undefined);
});
