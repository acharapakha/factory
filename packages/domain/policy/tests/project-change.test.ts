import { describe, expect, it } from "bun:test";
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
  if (!subject) expect.unreachable();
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
  if (!result.ok) expect.unreachable();
  return result.value.state;
}

describe("project change", () => {
  it("the project patch keeps earlier additions without copying inherited rules", () => {
    const subject = projectChangeSubject(change);
    if (!(subject?.operation === "add_protected_path")) expect.unreachable();
    expect(subject.patch).toStrictEqual({ "policy.protected_paths": ["a", change.path, "z"] });
    expect(hash({ ...change, prior: ["a", "z"] })).toBe(expected);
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
    expect(checkSettingsWrite(command, { ...context, stepUp })).toStrictEqual([]);
    expect(checkSettingsWrite(command, context)).toStrictEqual([{ rule: "step_up_invalid" }]);
  });

  it("only a new plain path or a trailing subtree is accepted, including after folding", () => {
    if (!projectChangeSubject({ ...change, path: "docs/a file.md" })) expect.unreachable();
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
      expect(projectChangeSubject({ ...change, path }), JSON.stringify(path)).toBe(undefined);
  });

  it("the effective diff must tighten just the requested path and keep every prior rule", () => {
    const delta = {
      path: { key: "policy.protected_paths" },
      direction: "tighten",
      previous: change.effective,
      next: [change.path, ...change.effective],
    };
    if (!isProtectedPathAddition(change.path, [delta])) expect.unreachable();
    for (const changes of [
      [],
      [delta, delta],
      [{ ...delta, direction: "mixed" }],
      [{ ...delta, path: { key: "policy.hard_deny" } }],
      [{ ...delta, next: [change.path] }],
      [{ ...delta, next: [...delta.next, "other"] }],
      [{ ...delta, next: change.effective }],
    ])
      expect(isProtectedPathAddition(change.path, changes)).toBe(false);
  });

  it("a proof follows one project change, login and set of pinned inputs", () => {
    const proof = verified("totp");
    const archive = { ...change, operation: "archive" } as const;
    const subject = projectChangeSubject(archive);
    if (!(subject?.operation === "archive" && subject.lifecycle === "archived" && !("patch" in subject)))
      expect.unreachable();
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
      expect(verifiedProjectChange(projectId, hash(input), proof, at(10))).toBe(false);
    if (!verifiedProjectChange(projectId, hash(archive), verified("totp", undefined, hash(archive)), at(10)))
      expect.unreachable();
  });

  it("an unverified login or inconsistent layer pins cannot produce a preview", () => {
    const { channel, ...login } = principal;
    expect(projectChangeSubject({ ...change, principal: { ...login, verifiedOwnerChannel: false } })).toBe(undefined);
    expect(projectChangeSubject({ ...change, expectedRevision: 9 })).toBe(undefined);
    for (const layerRevisionRefs of [[project], [owner, project, project], [{ ...owner, id: "" }, project]])
      expect(projectChangeSubject({ ...change, layerRevisionRefs })).toBe(undefined);
  });

  it("only a live TOTP for the configuration subject counts, even with the right digest", () => {
    const totp = verified("totp");
    if (!verifiedProjectChange(projectId, expected, totp, at(STEP_UP_TTL_MS - 1))) expect.unreachable();
    for (const proof of [undefined, verified("yes"), verified("recovery"), verified("totp", "approval")])
      expect(verifiedProjectChange(projectId, expected, proof, at(10))).toBe(false);
    expect(verifiedProjectChange("other", expected, totp, at(10))).toBe(false);
    expect(verifiedProjectChange(projectId, expected, totp, at(9))).toBe(false);
    expect(verifiedProjectChange(projectId, expected, totp, at(STEP_UP_TTL_MS))).toBe(false);
  });

  it("even with proof an ordinary write cannot remove the question deny", () => {
    const prior = { "policy.hard_deny": ["tool:pipeline_ask", "other"] };
    const given = { ...change, operation: "allow_questions", prior: prior["policy.hard_deny"] } as const;
    const input = { ...given, removals: ["tool:pipeline_ask"] };
    expect(projectChangeSubject({ ...input, prior: ["other"] })).toBe(undefined);
    // The command is for questions and skills. It never lifts another protection.
    for (const removals of [[], ["other"], ["tool:pipeline_ask", "other"], ["skill:absent"]])
      expect(projectChangeSubject({ ...given, removals })).toBe(undefined);
    const subject = projectChangeSubject(input);
    if (!(subject?.operation === "allow_questions")) expect.unreachable();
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
    expect(result).toStrictEqual([
      { rule: "deny_entry_dropped", key: "policy.hard_deny", entries: ["tool:pipeline_ask"] },
    ]);
  });

  it("a proof for a place covers the place and exactly what the owner was shown", () => {
    const place = {
      ...change,
      operation: "run_place",
      place: "machine",
      current: "sandbox",
      choices: 0,
      readable: ["~/Projects/shared"],
      commands: { test: "make test" },
    } as const;
    const proof = verified("totp", undefined, hash(place));
    if (!verifiedProjectChange(projectId, hash(place), proof, at(10))) expect.unreachable();
    for (const input of [
      { ...place, place: "sandbox", current: "machine" },
      { ...place, choices: 1 },
      { ...place, readable: [] },
      { ...place, commands: { test: "make check" } },
    ] as const)
      expect(verifiedProjectChange(projectId, hash(input), proof, at(10))).toBe(false);
    expect(projectChangeSubject({ ...place, place: "sandbox" })).toBe(undefined);
  });
});
