import { describe, expect, it } from "bun:test";
import { type Ref, validateProjectId } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { checkedProjectChange, confirmProjectChange, type ProjectChange } from "../src/api/index.ts";

function id(value: string) {
  if (!validateProjectId(value)) expect.unreachable();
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
      expect(caller).toStrictEqual(principal);
      if (name === missing) return undefined;
      if (!(name === "_instance" || name === projectId)) expect.unreachable();
      return { projectId: name === "_instance" ? instance : projectId };
    },
    async stepUp(owner) {
      if (owner.projectId !== instance) expect.unreachable();
      let expected = "";
      return {
        sampledAt: () => (verified ? 100 + delay : 100),
        waiting: async () => undefined,
        async challenge(id, hash, session) {
          expect(id).toBe(`project-change:${projectId}`);
          expect(session).toBe(principal.sessionId);
          expected = hash;
          return { ok: true, value: "challenge" };
        },
        async verify(challengeId, answer, aggregateDigest) {
          // Like the connectors: only the one expected answer verifies.
          if (answer !== (approvalCode ? "012345" : "yes")) return { ok: false, error: { kind: "invalid_input" } };
          if (!text.includes(change.commandId)) expect.unreachable();
          if (aggregateDigest !== expected) expect.unreachable();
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

describe("proof", () => {
  it("a plain yes covers only the displayed addition and the same login", async () => {
    const { host, preview } = terminal({ approvalCode: false, code: "yes" });
    const result = await confirmProjectChange(change, host);
    if (!result.ok) expect.unreachable();
    const proof = result.value;
    expect(checkedProjectChange(change, proof, proof.verifiedAt, true)).toBe(undefined);
    const checked = checkedProjectChange(change, proof, proof.verifiedAt, false);
    if (!(checked?.subject.operation === "add_protected_path")) expect.unreachable();
    expect(checked.subject.patch).toStrictEqual({ "policy.protected_paths": [change.path, "z"] });
    expect<unknown>(checked.subjectDigest).toBe(proof.challenge.aggregateDigest);
    if (!preview().includes(`Add "${change.path}" to policy.protected_paths for ${projectId}`)) expect.unreachable();
    expect(preview()).toMatch(/cannot be undone.*\nProject revision 3 → 4\nCommand change-1/);
    const renewed = { ...principal, sessionId: "another" };
    for (const other of [
      { ...change, principal: renewed },
      { ...change, path: "other" },
    ])
      expect(checkedProjectChange(other, proof, proof.verifiedAt, false)).toBe(undefined);
    expect(checkedProjectChange(change, proof, proof.challenge.expiresAt, false)).toBe(undefined);
  });

  it("archive shows the project version and proves the final lifecycle", async () => {
    const { host, preview } = terminal();
    const archive = { ...change, operation: "archive" } as const;
    const answer = await confirmProjectChange(archive, host);
    if (!answer.ok) expect.unreachable();
    if (!preview().includes(`Archive ${projectId} permanently`)) expect.unreachable();
    expect(preview()).toMatch(/Project version 7 → 8/);
    const { verifiedAt } = answer.value;
    const subject = checkedProjectChange(archive, answer.value, verifiedAt)?.subject;
    if (!(subject?.operation === "archive" && subject.lifecycle === "archived")) expect.unreachable();
    expect(checkedProjectChange(change, answer.value, verifiedAt)).toBe(undefined);
  });

  it("both grants are needed before the prompt, which accepts only six digits", async () => {
    for (const missing of ["_instance", projectId]) {
      const { host, preview } = terminal({ missing });
      expect(await confirmProjectChange(change, host)).toStrictEqual({ ok: false, error: "not_owner" });
      expect(preview()).toBe("");
    }
    for (const code of ["yes", "recovery-code", "12345", "1234567"])
      expect(await confirmProjectChange(change, terminal({ code }).host)).toStrictEqual({
        ok: false,
        error: "invalid_input",
      });
  });

  it("an approval answer or a five-minute wait cannot confirm the preview", async () => {
    for (const options of [{ approval: true }, { delay: 300_000 }])
      if ((await confirmProjectChange(change, terminal(options).host)).ok !== false) expect.unreachable();
  });

  it("allowing questions binds the exact removal to its setup, login, command and revision", async () => {
    const { host, preview } = terminal();
    const prior = ["first", "skill:tdd", "tool:pipeline_ask"];
    const allow = {
      ...change,
      operation: "allow_questions",
      prior,
      removals: ["skill:tdd", "tool:pipeline_ask"],
    } as const;
    const result = await confirmProjectChange(allow, host);
    if (!result.ok) expect.unreachable();
    expect(preview()).toMatch(/: skill:tdd, tool:pipeline_ask\. .*Open tickets.*without.*\nProject revision 3 → 4/);
    const proof = result.value;
    const checked = (input: ProjectChange) => checkedProjectChange(input, proof, proof.verifiedAt)?.subject;
    const subject = checked(allow);
    if (!(subject?.operation === "allow_questions")) expect.unreachable();
    expect(subject.patch).toStrictEqual({ "policy.hard_deny": ["first"] });
    for (const other of [
      change,
      { ...allow, prior: ["skill:tdd", "tool:pipeline_ask"] },
      { ...allow, removals: ["tool:pipeline_ask"] },
      { ...allow, commandId: "other" },
      { ...allow, setupDigest: digest("other") },
      { ...allow, principal: { ...principal, sessionId: "other" } },
      { ...allow, expectedRevision: 4 },
    ])
      expect(checked(other)).toBe(undefined);
    for (const code of ["yes", "recovery-code", ""])
      if ((await confirmProjectChange(allow, terminal({ code }).host)).ok !== false) expect.unreachable();
    expect(checkedProjectChange(allow, proof, proof.challenge.expiresAt)).toBe(undefined);
  });

  it("moving to the Mac needs a yes to the words of what agents can do there, from the owner alone", async () => {
    const mac = {
      ...change,
      operation: "run_place",
      place: "machine",
      current: "sandbox",
      choices: 0,
      readable: ["~/Projects/shared"],
      commands: { test: "swift test" },
    } as const;
    const { host, preview } = terminal({ approvalCode: false, code: "yes" });
    const result = await confirmProjectChange(mac, host);
    if (!result.ok) expect.unreachable();
    expect(preview()).toContain(`the agents of ${projectId} work directly on this Mac, without a container`);
    expect(preview()).toContain('Homebrew without its etc and var, and "~/Projects/shared".');
    expect(preview()).toContain("They have none of your logins");
    expect(preview()).toContain('The factory gives them these commands: test: "swift test".');
    expect(preview()).toMatch(/Open tickets end where they began\.[\s\S]*\nPlace choice 0 → 1\nCommand change-1/);
    const subject = checkedProjectChange(mac, result.value, result.value.verifiedAt, false)?.subject;
    if (!(subject?.operation === "run_place" && subject.place === "machine")) expect.unreachable();
    expect(checkedProjectChange({ ...mac, readable: [] }, result.value, result.value.verifiedAt, false)).toBe(
      undefined,
    );

    // Without the owner's yes nothing is confirmed, and no other login gets as far as the words.
    for (const code of ["", "no"])
      expect(await confirmProjectChange(mac, terminal({ approvalCode: false, code }).host)).toStrictEqual({
        ok: false,
        error: "invalid_input",
      });
    const other = terminal({ approvalCode: false, code: "yes", missing: "_instance" });
    expect(await confirmProjectChange(mac, other.host)).toStrictEqual({ ok: false, error: "not_owner" });
    const agent = { ...mac, principal: { ...principal, verifiedOwnerChannel: false } } as unknown as ProjectChange;
    const refused = terminal({ approvalCode: false, code: "yes" });
    expect(await confirmProjectChange(agent, refused.host)).toStrictEqual({ ok: false, error: "invalid_change" });
    expect(other.preview() + refused.preview()).toBe("");
  });
});
