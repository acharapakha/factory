import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  validateCommonPackDefaults,
  validatePolicyPreset,
  validateProjectEffectiveSettings,
  validateWorkTypePackEntry,
} from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { type ResolutionInputs, resolve } from "@acharapakha/factory-domain/settings";
import { parse } from "yaml";
import {
  checkWorkType,
  claimsOf,
  draftProjectFile,
  parseProjectFile,
  parseProjectFileWithLaunch,
  runtimeManifest,
  SERVED_TOOLS,
  type SetupHost,
  type SetupInput,
  servedTools,
  setUpProject,
  unservedEntries,
} from "../src/api/index.ts";

function fixture<T>(path: string, check: (input: unknown) => input is T) {
  const input: unknown = parse(readFileSync(new URL(`../../../packs/pack-core/${path}.yaml`, import.meta.url), "utf8"));
  assert(check(input));
  return input;
}
const defaults: ResolutionInputs = {
  host: {
    providers: {
      claude: { adapter: "claude", image: "example/claude:1" },
      codex: { adapter: "disabled", image: "disabled" },
      agy: { adapter: "disabled", image: "disabled" },
    },
    capabilities: [],
    artifactsRoot: "/tmp/artifacts",
    localDecisionEndpoint: "http://localhost:8080",
    localDecisionModel: "local",
  },
  pack: {
    common: fixture("defaults/common", validateCommonPackDefaults),
    presets: ["observe", "restricted", "supervised", "standard"].map((id) =>
      fixture(`policy/presets/${id}`, validatePolicyPreset),
    ),
  },
};
const file = `projectId: 0f0e0d0c-0b0a-4908-8706-050403020100
provider: claude
profileId: default
model: claude-test-1
effort: high
workType: change
allowedTeamIds: [team]
configuration:
  configId: config
  repos:
    - repoId: repo
      codeHostInstanceId: host
      externalRepoId: remote
      baseRef: main
  connectors: [{port: code-host, connector: connector-github, slot: main, requiredCapabilities: [], connectorInstanceId: host, enrollmentGeneration: 1, configDigest: "sha256:${"a".repeat(64)}"}]
  profileImports: []
settings:
  project.parallelism.max_sessions: 4`;

// Provisioning must see the selected configuration and its proof obligation.
test("resolve a project and report gated changes", () => {
  const parsed = parseProjectFile(file, defaults);
  assert(parsed.ok, JSON.stringify(parsed.ok ? null : parsed.error));
  assert.equal(parsed.value.values["project.parallelism.max_sessions"], 4);
  assert.equal(parsed.value.values["project.configuration"], "config");
  assert.deepEqual(parsed.value.ownerProof, [{ key: "project.configuration", gate: "t3", line: 9 }]);
});

test("the effective settings response accepts the resolved caps of a real work type", () => {
  const path = new URL("../../../packs/pack-ticket/work-types/ticket-with-review.yaml", import.meta.url);
  const workType: unknown = parse(readFileSync(path, "utf8"));
  assert.ok(validateWorkTypePackEntry(workType));
  const resolved = resolve({ ...defaults, pack: { ...defaults.pack, workTypes: [workType] } });
  assert.ok(resolved.ok);
  const key = "work_type.{id}.loop_caps.{edge}";
  const value = resolved.value.values[key];
  assert.ok(Object.hasOwn(value, "ticket_with_review.ship_review_again"));
  const memberOrigins = Object.fromEntries(
    Object.keys(resolved.value.provenance[key]).map((member) => [member, "pack"]),
  );
  const answer = { projectId: "0f0e0d0c-0b0a-4908-8706-050403020100", settings: [{ key, value, memberOrigins }] };
  assert.ok(validateProjectEffectiveSettings(answer), JSON.stringify(validateProjectEffectiveSettings.errors));
});

test("only a file that names the question deny passes it to a draft", () => {
  for (const named of [false, true]) {
    const parsed = parseProjectFileWithLaunch(
      file + (named ? "\n  policy.hard_deny:\n    - tool:pipeline_ask" : ""),
      defaults,
    );
    assert.ok(parsed.ok);
    const { project } = parsed.value;
    assert.equal(project.questionLine, named ? 20 : undefined);
    const { provider, profileId, workType, allowedTeamIds, configuration, settings } = project;
    const source = digest(
      JSON.parse(JSON.stringify({ setup: { provider, profileId, workType, allowedTeamIds, configuration }, settings })),
    );
    const values = { ...project.values, "policy.hard_deny": ["tool:pipeline_ask", "effect:git_push"] };
    const draft = draftProjectFile(
      parsed.value,
      defaults,
      { digest: source, values },
      { projectId: project.projectId, allowedTeamIds, configuration },
    );
    assert.ok(draft);
    assert.equal(draft.text.includes("tool:pipeline_ask"), named);
    assert.ok(draft.text.includes("effect:git_push"));
    assert.equal(Boolean(draft.questionNotice), !named);
  }
});

test("drafts inherit skill and tool denials named in the source file", () => {
  const denials = ["skill:owner-skill", "tool:owner-tool"];
  const parsed = parseProjectFileWithLaunch(`${file}\n  policy.hard_deny: [${denials.join(", ")}]`, defaults);
  assert.ok(parsed.ok);
  const { project } = parsed.value;
  const { provider, profileId, workType, allowedTeamIds, configuration, settings } = project;
  const source = digest(
    JSON.parse(JSON.stringify({ setup: { provider, profileId, workType, allowedTeamIds, configuration }, settings })),
  );
  const values = {
    ...project.values,
    "policy.hard_deny": [...denials, "skill:missing-skill", "tool:missing-tool", "effect:git_push"],
    "policy.protected_paths": ["skill:kept"],
  };
  const draft = draftProjectFile(
    parsed.value,
    defaults,
    { digest: source, values },
    { projectId: project.projectId, allowedTeamIds, configuration },
  );
  assert.ok(draft);
  const next = parseProjectFile(draft.text, defaults);
  assert.ok(next.ok);
  assert.deepEqual(next.value.settings["policy.hard_deny"], [...denials, "effect:git_push"]);
  assert.deepEqual(next.value.settings["policy.protected_paths"], ["skill:kept"]);
});

test("projects pin checkpoint alongside the served tools", () => {
  assert.equal(
    digest([...SERVED_TOOLS]),
    digest([
      "checkpoint",
      "evidence_read",
      "get_work_context",
      "own_tool",
      "pipeline_ask",
      "pipeline_read",
      "record_evidence",
    ]),
  );
});

// Why: a chat, a service and the API write settings. Only the owner's own line in this file may switch helpers on.
test("helpers are a launch switch, not a setting", () => {
  assert.deepEqual(servedTools(true), ["delegate", ...SERVED_TOOLS]);
  assert.deepEqual(servedTools(false), SERVED_TOOLS);
  // Complete values, so that only the missing key can refuse them.
  const setting = "{ enabled: true, maxDepth: 1, maxHelpers: 4, maxRounds: 2, helperTimeMs: 1800000 }";
  assert.equal(parseProjectFile(`${file}\n  project.delegation: ${setting}`, defaults).ok, false);
  assert.deepEqual(parseProjectFile(`${file}\nhelpers: 1`, defaults), {
    ok: false,
    error: { code: "invalid_helpers", line: 19 },
  });
});

// Why: every start reads this line for itself. A project that stored it would refuse the change after its first ticket.
test("setup checks the launch switches without storing them", () => {
  const without = parseProjectFile(file, defaults);
  for (const line of [
    "approvalCode: true",
    "approvalCode: false # a plain yes",
    'criticalPaths: ["infra/**"]',
    "allowedHosts: [registry.npmjs.org]",
    "passthrough: false",
    "reviewApproval: false",
    "helpers: true",
    "linearProjectId: 8a6a30f3-0000-4000-8000-000000000001",
    "approvalCode: false\npassthrough: true",
    "approvalCode: false\nreviewApproval: true",
  ])
    assert.deepEqual(parseProjectFile(`${file}\n${line}`, defaults), without);
});

// A diagnostic should point at the offending field without exposing its contents.
for (const [name, text, line] of [
  // The database keeps projects by this exact form only.
  ["short project ID", file.replace(/projectId: .*/, "projectId: example"), 1],
  ["uppercase project ID", file.replace(/projectId: .*/, (line) => `projectId: ${line.slice(11).toUpperCase()}`), 1],
  ["profile ID", file.replace("profileId: default", "profileId: Default"), 3],
  ["effort", file.replace("effort: high", "effort: HIGH"), 5],
  ["provider", file.replace("claude", "Not an ID"), 2],
  ["unknown", `${file}\nsecret: hidden`, 19],
  ["approval code in words", `${file}\napprovalCode: "false"`, 19],
  ["approval code without a value", `${file}\napprovalCode:`, 19],
  ["passthrough in words", `${file}\npassthrough: "true"`, 19],
  // Without the other line a code is needed, and a line in a file must not replace it.
  ["passthrough beside a code", `${file}\npassthrough: true`, 19],
  ["review approval beside a code", `${file}\nreviewApproval: true`, 19],
  ["critical paths without a list", `${file}\ncriticalPaths: infra/**`, 19],
  ["critical paths with a number", `${file}\ncriticalPaths: [1]`, 19],
  ["duplicate", `${file}\nprovider: claude`, 19],
  ["nested", file.replace("baseRef: main", "baseRef: main\n      extra: hidden"), 15],
  ["empty repos", file.replace(/repos:[\s\S]*?main/, "repos: []"), 10],
  ["missing repos", file.replace(/ {2}repos:[\s\S]*?main\n/, ""), 8],
  ["unknown setting", file.replace("project.parallelism.max_sessions", "unknown"), 18],
  ["zero money limit", `${file}\n  spend.hard_cap: { variant: money, limit: { currency: USD, amount: "0.00" } }`, 19],
  ["foreign currency", `${file}\n  spend.hard_cap: { variant: money, limit: { currency: EUR, amount: "1" } }`, 19],
  ["zero warning", `${file}\n  spend.warn_thresholds: [0, 1]`, 19],
  ["invalid setting", file.replace(": 4", ": -1"), 18],
  [
    "conflicting configuration",
    file.replace("project.parallelism.max_sessions: 4", "project.configuration: other"),
    18,
  ],
  // The agent's container gets no project secrets, and nothing scans its output for any.
  [
    "a project's secret store",
    file
      .replace(
        "  profileImports: []",
        `    - {port: secret-store, connector: connector-secrets-file, slot: main, requiredCapabilities: [], connectorInstanceId: files, enrollmentGeneration: 1, configDigest: "sha256:${"a".repeat(64)}"}\n  profileImports: []`,
      )
      .replace("connectors: [{", "connectors:\n    - {")
      .replace("}]\n", "}\n"),
    17,
  ],
  ["alias", file.replace("claude", "*other"), 2],
] as const)
  test(`reject ${name}`, () => {
    const parsed = parseProjectFile(text, defaults);
    assert(!parsed.ok);
    assert.equal(parsed.error.line, line, JSON.stringify(parsed.error));
    assert(!JSON.stringify(parsed.error).includes("hidden"));
  });

test("reject host lists that the runner could not use", () => {
  for (const value of [
    "",
    "registry.npmjs.org",
    "[true]",
    "[LOCAL.example]",
    "[127.0.0.1]",
    "[localhost]",
    '[" *.example.org"]',
    "[https://hidden.example]",
    "[hidden.example:443]",
    "[hidden.example/path]",
  ]) {
    assert.deepEqual(
      parseProjectFile(`${file}\nallowedHosts: ${value}`, defaults),
      {
        ok: false,
        error: { code: "invalid_allowed_hosts", line: 19 },
      },
      value,
    );
  }
});

// Why: a code must never be bypassed, and a project without one can opt out.
test("review approval defaults on only with the code explicitly off", () => {
  const read = (lines: string) => {
    const parsed = parseProjectFileWithLaunch(`${file}${lines}`, defaults);
    return parsed.ok ? parsed.value.launch.reviewApproval : parsed.error.code;
  };
  assert.equal(read(""), false);
  assert.equal(read("\nreviewApproval: false"), false);
  assert.equal(read("\napprovalCode: false"), true);
  assert.equal(read("\napprovalCode: false\nreviewApproval: false"), false);
  assert.equal(read("\napprovalCode: true"), false);
  assert.equal(read("\napprovalCode: false\nreviewApproval: true"), true);
  for (const lines of [
    "\nreviewApproval: true",
    "\napprovalCode: true\nreviewApproval: true",
    '\napprovalCode: false\nreviewApproval: "true"',
    "\nreviewApproval: 0",
    "\nreviewApproval:",
  ])
    assert.equal(read(lines), "invalid_review_approval", lines);
});

// Why: the tickets of a report go into the Linear project that this line names, and into none without it.
test("take an optional Linear project as a launch value", () => {
  const launch = (text: string) => {
    const parsed = parseProjectFileWithLaunch(text, defaults);
    assert(parsed.ok, JSON.stringify(parsed.ok ? null : parsed.error));
    return parsed.value.launch;
  };
  assert.equal(launch(`${file}\nlinearProjectId: linear-project`).linearProjectId, "linear-project");
  assert(!("linearProjectId" in launch(file)));
  for (const value of ["", '""', "1", "true", "[linear-project]", "hidden project", "https://hidden.example/a b"])
    assert.deepEqual(
      parseProjectFile(`${file}\nlinearProjectId: ${value}`, defaults),
      { ok: false, error: { code: "invalid_linear_project", line: 19 } },
      value,
    );
});

// A schema-valid policy relaxation still requires an explicit widening.
test("reject implicit widening", () => {
  const parsed = parseProjectFile(`${file}\n  project.ship_gate.policy: two_way_auto`, defaults);
  assert.deepEqual(parsed, { ok: false, error: { code: "loosened_without_widen", line: 19 } });
});

// An explicit delta needs a citation and owner proof at its own source line.
test("locate a gated widening", () => {
  const parsed = parseProjectFile(
    file +
      `
  policy.widen.{ruleId}:
    ship:
      widen: true
      targetKey: project.ship_gate.policy
      fromBaseline: always_ask
      toValue: two_way_auto
      reason: reviewed
      citationRef: evidence`,
    defaults,
  );
  assert(parsed.ok, JSON.stringify(parsed.ok ? null : parsed.error));
  assert(
    parsed.value.ownerProof.some(
      (p) => p.key === "project.ship_gate.policy" && p.gate === "t3_citation" && p.line === 20,
    ),
    JSON.stringify(parsed.value.ownerProof),
  );
});

// Each threshold needs independently traceable proof.
test("locate individual threshold changes", () => {
  const key = "decide.thresholds.{kind}";
  const parsed = parseProjectFile(`${file}\n  ${key}:\n    review: 0.8\n    triage: 0.9`, {
    ...defaults,
    layers: { project: { revision: 1, values: { [key]: { review: 1, triage: 1 } } } },
  });
  assert(parsed.ok);
  assert.deepEqual(
    parsed.value.ownerProof.filter((p) => p.key === key),
    [
      { key, member: "review", gate: "t3", line: 20 },
      { key, member: "triage", gate: "t3", line: 21 },
    ],
  );
});

const reviewFile = file.replace("workType: change", "workType: ticket_with_review");

function parseProject(text: string, inputs = defaults) {
  const result = parseProjectFile(text, inputs);
  assert(result.ok, JSON.stringify(result.ok ? null : result.error));
  return result.value;
}

// Why: old files must keep their primary profile and derive a review profile only when needed.
test("normalize legacy single-profile and review project files", () => {
  const single = parseProject(file.replace("workType: change", "workType: ticket_without_validation"));
  assert.deepEqual(single.profiles, {
    default: { provider: "claude", model: "claude-test-1", effort: "high", modelClass: "coding" },
  });
  assert.deepEqual(single.bindings, { lead: { chain: ["default"] } });
  const review = parseProject(reviewFile);
  assert.deepEqual(review.profiles, {
    ...single.profiles,
    "default-review": { ...single.profiles.default, modelClass: "review" },
  });
  assert.deepEqual(review.bindings, { ...single.bindings, validator: { chain: ["default-review"] } });
  for (const project of [single, review]) {
    assert.deepEqual(project.values["user.model_profiles.{id}"], project.profiles);
    assert.deepEqual(project.values["project.bindings.{role}"], project.bindings);
  }
});

// Why: the primary ID is fixed after the first ticket. A review must still start with that ID.
test("derive a stable review profile for a primary ID too long for the suffix and reject collisions", () => {
  const id = "a".repeat(58);
  const text = reviewFile.replace("profileId: default", `profileId: ${id}`);
  const project = parseProject(text);
  const reviewer = project.bindings.validator?.chain[0];
  assert(reviewer && reviewer.length <= 64 && reviewer !== id);
  assert.equal(project.profileId, id);
  assert.deepEqual(parseProject(text).bindings, project.bindings);
  assert.deepEqual(
    parseProjectFile(
      `${text}\nprofiles:\n  ${reviewer}: { provider: claude, model: test, effort: high, modelClass: review }`,
      defaults,
    ),
    { ok: false, error: { code: "reserved_review_profile", line: 20 } },
  );
});

// Why: even a distinction on an empty chain belongs to the stored patch and its digest.
test("empty chains keep the original settings and use the same review defaults", () => {
  const bindings = { validator: { chain: [], distinct_provider_from: "lead" } };
  const legacy = parseProject(`${reviewFile}\n  "project.bindings.{role}": ${JSON.stringify(bindings)}`);
  const review = parseProject(reviewFile);
  assert.deepEqual(legacy.bindings, review.bindings);
  assert.deepEqual(legacy.settings, { ...review.settings, "project.bindings.{role}": bindings });
  assert.deepEqual(legacy.ownerProof, review.ownerProof);
});

// Why: projects share the owner's layer and setup patches it by ID.
test("keep another project's profile when resolving the file", () => {
  const other = { provider: "claude", model: "other", effort: "low", modelClass: "coding" } as const;
  const user = { revision: 3, values: { "user.model_profiles.{id}": { other } } };
  const project = parseProject(reviewFile, { ...defaults, layers: { user } });
  assert.deepEqual(project.values["user.model_profiles.{id}"], { other, ...project.profiles });
});

// Why: resolving the file must not reset an existing owner's settings to their first revision.
test("use the existing owner layer revision when resolving the primary profile", () => {
  const user = { revision: 3, values: {} };
  const project = parseProject(reviewFile, { ...defaults, layers: { user } });
  assert.equal(project.profileRevision, user.revision);
});

test("accept direct, queue and omitted merge settings", () => {
  for (const merge of ["direct", "queue"] as const) assert.equal(parseProject(`${file}\nmerge: ${merge}`).merge, merge);
  assert(!("merge" in parseProject(file)));
});

test("refuse an external merge setting", () => {
  assert.deepEqual(parseProjectFile(`${file}\nmerge: external`, defaults), {
    ok: false,
    error: { code: "unsupported_merge", line: 19, message: "`merge: external` isn't supported yet." },
  });
});

test("reject invalid merge settings", () => {
  for (const value of ["", '""', "Direct", "auto", "true", "[queue]", "hidden"])
    assert.deepEqual(
      parseProjectFile(`${file}\nmerge: ${value}`, defaults),
      { ok: false, error: { code: "invalid_merge", line: 19 } },
      value,
    );
});

/** As much of a work type as setup reads: a writer and a ship stage. */
const changeKind = (typeId: string, gates: readonly string[] = []) => ({
  definition: {
    typeId,
    initialStage: "implement",
    edges: [],
    requiredOutputs: [],
    humanCheckpoints: [],
    permittedEffectClasses: [],
    completionPredicates: [],
    terminationOutcomes: [],
  },
  stageBindings: [
    { stageId: "implement", primaryRole: "lead", parallelism: "single", gates },
    { stageId: "ship", primaryRole: "lead", parallelism: "single", gates: ["ship_gate"] },
  ],
});

// Why: a new file is enough for a new kind, and a kind that can't run has to say why.
test("accept a project kind by its stages, not by its name", () => {
  const report = {
    definition: { ...changeKind("overview").definition, initialStage: "investigate" },
    stageBindings: [
      {
        stageId: "investigate",
        primaryRole: "researcher",
        parallelism: "single",
        gates: [],
        permittedEffectClasses: [],
      },
    ],
  };
  const kinds = [changeKind("documentation"), changeKind("research"), report, changeKind("broken", ["validator"])];
  const workTypes = kinds as unknown as Parameters<typeof checkWorkType>[1];
  checkWorkType("documentation", workTypes);
  assert.throws(() => checkWorkType("broken", workTypes), {
    code: "cannot_run",
    why: "stage implement needs gates that are not carried yet: validator",
    workTypes: ["documentation"],
  });
  for (const name of ["research", "overview"])
    assert.throws(() => checkWorkType(name, workTypes), { code: "ticket_only", workTypes: ["documentation"] });
});

// Why: a skill that is named but doesn't ship would fail every start, so the two lists have to fit together.
test("put each shipped skill into the release and deny every other one", () => {
  const skills = [{ name: "tdd", digest: digest("tdd") }];
  const packs = { common: { ...defaults.pack.common, commonSkills: ["handoff", "tdd"] }, roles: [], workTypes: [] };
  const denied = unservedEntries(packs, skills, { "session.skills": ["own", "tdd"], "session.tools": [] });
  assert.deepEqual(
    denied.filter((entry) => entry.startsWith("skill:")),
    ["skill:handoff", "skill:own"],
  );
  const pin = { adapterVersion: "1", configDigest: digest("model"), cliVersion: "1", cliDigest: digest("program") };
  const facts = { pins: { default: pin }, sandboxImageDigest: digest("image"), workflowBuild: "build-1", packs: [] };
  const catalogue = SERVED_TOOLS.map((name) => ({ name, version: "1", inputSchemaId: "in", outputSchemaId: "out" }));
  const manifest = runtimeManifest(
    { profileId: "default", storedProfiles: parseProject(file).profiles, helpers: false },
    facts,
    catalogue as unknown as SetupInput["catalogue"],
    skills,
  );
  assert.deepEqual(
    manifest.skills.map((skill) => [skill.kind, skill.family, skill.digest]),
    [["skill", "tdd", digest("tdd")]],
  );
});

/** The digest that setup claims the project with. The stubs end the setup there, so it writes nothing. */
async function claimedDigest(text: string) {
  let claimed: string | undefined;
  const host = {
    directory: {
      exclusively: <T>(work: (held: () => Promise<void>) => Promise<T>) => work(async () => {}),
      claim: async ({ digest }: { digest: string }) => {
        claimed = digest;
        throw new Error("claimed");
      },
    },
    repositories: { resolveScope: async () => ({ ok: false, error: "new" }) },
  } as unknown as SetupHost;
  const workType = changeKind("ticket_without_validation");
  const input = {
    project: parseProject(text.replace("workType: change", "workType: ticket_without_validation")),
    owner: { instanceId: "instance", kind: "user", actorId: "owner" },
    instanceId: "instance",
    defaults,
    packs: { workTypes: [workType] },
  } as unknown as SetupInput;
  await assert.rejects(setUpProject(input, host), /claimed/);
  return claimed;
}

// Why: a changed way to merge is a changed setup, and a file that never named one must not count as changed.
test("count the way to merge in the file digest only when it is there", async () => {
  const without = await claimedDigest(file);
  assert.equal(without, "sha256:983c5bd809ab73afd04a2b11338e1a688e1129649d12d157825216632a625ef0");
  const digests: (string | undefined)[] = [without];
  for (const merge of ["direct", "queue"]) digests.push(await claimedDigest(`${file}\nmerge: ${merge}`));
  assert.equal(new Set(digests).size, 3);
});

// Why: two projects must never take tickets of one team, and a stored project must keep its key.
test("claim the repositories and the teams of a project's tracker", () => {
  const claims = (
    connector: string,
    connectorInstanceId: string,
    name: (repository: { externalRepoId: string }) => string | undefined = ({ externalRepoId }) => externalRepoId,
  ) => {
    const tracker = `{port: work-source, connector: ${connector}, slot: main, requiredCapabilities: [], connectorInstanceId: "${connectorInstanceId}", enrollmentGeneration: 1, configDigest: "sha256:${"a".repeat(64)}"}`;
    const parsed = parseProjectFile(file.replace("  connectors: [", `  connectors: [${tracker}, `), defaults);
    assert.ok(parsed.ok, JSON.stringify(parsed));
    return claimsOf(parsed.value, (_configuration, repository) => name(repository));
  };
  assert.deepEqual(claims("connector-linear", "linear:agent:organization:user"), {
    repositories: ["remote"],
    teams: ['["organization","team"]'],
  });
  assert.equal(claims("connector-linear", "linear:agent:organization:user", () => undefined).repositories, undefined);
  assert.deepEqual(claims("connector-other-2", "other:site:user").teams, ['["other:site:user","team"]']);
  // A Linear connector without an organization claims nothing that could be compared.
  assert.equal(claims("connector-linear", "linear:agent:organization").teams, undefined);
});
