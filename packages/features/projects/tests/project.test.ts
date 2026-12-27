import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  validateCommonPackDefaults,
  validatePolicyPreset,
  validateRoleDefinition,
  validateWorkTypePackEntry,
} from "@acharapakha/factory-contracts";
import type { ResolutionInputs } from "@acharapakha/factory-domain/settings";
import { parse } from "yaml";
import { machineDefaults, parseProjectFile, readProjectProfiles, setUpProject } from "../src/api/index.ts";

function fixture<T>(path: string, check: (input: unknown) => input is T) {
  const input: unknown = parse(readFileSync(new URL(`../../../packs/${path}.yaml`, import.meta.url), "utf8"));
  assert(check(input));
  return input;
}
const common = fixture("pack-core/defaults/common", validateCommonPackDefaults);
const presets = ["observe", "restricted", "supervised", "standard"].map((id) =>
  fixture(`pack-core/policy/presets/${id}`, validatePolicyPreset),
);
const roles = ["architect", "communicator", "lead", "researcher", "validator"].map((id) =>
  fixture(`pack-core/roles/${id}`, validateRoleDefinition),
);
const workTypes = ["ticket-first", "ticket-with-review", "ticket"].map((id) =>
  fixture(`pack-ticket/work-types/${id}`, validateWorkTypePackEntry),
);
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
  pack: { common, presets },
};
const packedDefaults = machineDefaults({ image: "none", dataRoot: "/" }, { common, presets, roles, workTypes });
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

// Why: every start reads this line for itself. A project that stored it would refuse the change after its first ticket.
test("the lines about approvals are checked and aren't part of what the project stores", () => {
  const without = parseProjectFile(file, defaults);
  for (const line of [
    "approvalCode: true",
    "approvalCode: false # a plain yes",
    'criticalPaths: ["infra/**"]',
    "passthrough: false",
    "approvalCode: false\npassthrough: true",
  ])
    assert.deepEqual(parseProjectFile(`${file}\n${line}`, defaults), without);
});

// A diagnostic should point at the offending field without exposing its contents.
for (const [name, text, line] of [
  // The database keeps projects by this exact form only.
  ["short project ID", file.replace(/projectId: .*/, "projectId: example"), 1],
  ["uppercase project ID", file.replace(/projectId: .*/, (line) => `projectId: ${line.slice(11).toUpperCase()}`), 1],
  ["provider", file.replace("claude", "codex"), 2],
  ["unknown", `${file}\nsecret: hidden`, 19],
  ["approval code in words", `${file}\napprovalCode: "false"`, 19],
  ["approval code without a value", `${file}\napprovalCode:`, 19],
  ["passthrough in words", `${file}\npassthrough: "true"`, 19],
  // Without the other line a code is needed, and a line in a file must not replace it.
  ["passthrough beside a code", `${file}\npassthrough: true`, 19],
  ["critical paths without a list", `${file}\ncriticalPaths: infra/**`, 19],
  ["critical paths with a number", `${file}\ncriticalPaths: [1]`, 19],
  ["duplicate", `${file}\nprovider: claude`, 19],
  ["nested", file.replace("baseRef: main", "baseRef: main\n      extra: hidden"), 15],
  ["empty repos", file.replace(/repos:[\s\S]*?main/, "repos: []"), 10],
  ["missing repos", file.replace(/ {2}repos:[\s\S]*?main\n/, ""), 8],
  ["unknown setting", file.replace("project.parallelism.max_sessions", "unknown"), 18],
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

function parseProject(text: string, inputs = packedDefaults) {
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

// Why: checking a project file must accept well-formed Codex profiles and chains before a Codex worker is enabled on the host, without claiming in resolved machine settings that Codex is enabled.
test("accept Codex profiles and chains while keeping host Codex provider disabled", () => {
  const configured = `${reviewFile}
  "project.bindings.{role}":
    lead: { chain: [default, sol] }
    validator: { chain: [astra, second], distinct_provider_from: lead }
profiles:
  sol: { provider: codex, model: gpt-6.2-sol, effort: low, modelClass: coding }
  astra: { provider: codex, model: gpt-6.3-astra, effort: high, modelClass: review }
  second: { provider: claude, model: claude-test-2, effort: high, modelClass: review }`;

  for (const checkInputs of [packedDefaults, machineDefaults({ image: "none", dataRoot: "/" }, { common, presets })]) {
    const parsed = parseProject(configured, checkInputs);
    assert.deepEqual(parsed.profiles, {
      default: { provider: "claude", model: "claude-test-1", effort: "high", modelClass: "coding" },
      sol: { provider: "codex", model: "gpt-6.2-sol", effort: "low", modelClass: "coding" },
      astra: { provider: "codex", model: "gpt-6.3-astra", effort: "high", modelClass: "review" },
      second: { provider: "claude", model: "claude-test-2", effort: "high", modelClass: "review" },
    });
    assert.deepEqual(parsed.bindings, {
      lead: { chain: ["default", "sol"] },
      validator: { chain: ["astra", "second"], distinct_provider_from: "lead" },
    });
    assert.deepEqual(parsed.values["user.model_profiles.{id}"], parsed.profiles);
    assert.deepEqual(parsed.values["project.bindings.{role}"], parsed.bindings);
    assert.deepEqual(parsed.values["machine.providers.codex"], { adapter: "disabled", image: "disabled" });
  }

  const standalone = readProjectProfiles(parse(configured), { roles, workTypes });
  assert(standalone.ok);
  assert.deepEqual(standalone.value.profiles, parseProject(configured).profiles);
});

const bound = `${reviewFile}
  "project.bindings.{role}":
    lead: { chain: [default] }
    validator:
      chain: [astra]
      distinct_provider_from: lead
profiles:
  astra: { provider: codex, model: test, effort: high, modelClass: review }`;

// Why: the release has just the primary profile. Refuse before even taking the setup lock.
test("a valid Codex reviewer cannot start provisioning yet", async () => {
  const project = parseProject(bound);
  const unexpected = () => assert.fail("setup reached the host");
  await assert.rejects(
    setUpProject(
      {
        project,
        model: project.model,
        owner: { kind: "human", actorId: "owner", instanceId: "local" },
        instanceId: "local",
        machineId: "host",
        defaults: packedDefaults,
        packs: { common, roles, workTypes },
        catalogue: [],
      },
      {
        directory: { exclusively: unexpected, claim: unexpected, move: unexpected },
        repositories: { resolveScope: unexpected },
        ensureNamespace: unexpected,
        ensureFolders: unexpected,
        copyRepository: unexpected,
        checkTracker: unexpected,
        runtimeFacts: unexpected,
        now: unexpected,
      },
    ),
    { code: "unsupported_bindings" },
  );
});

// Why: the primary ID is fixed after the first ticket. A review must still start with that ID.
test("derive a stable review profile for a full-length primary ID and reject collisions", () => {
  const id = "a".repeat(64);
  const text = reviewFile.replace("profileId: default", `profileId: ${id}`);
  const project = parseProject(text);
  const reviewer = project.bindings.validator?.chain[0];
  assert(reviewer && reviewer.length <= 64 && reviewer !== id);
  assert.equal(project.profileId, id);
  assert.deepEqual(parseProject(text).bindings, project.bindings);
  assert.deepEqual(
    parseProjectFile(
      `${text}\nprofiles:\n  ${reviewer}: { provider: claude, model: test, effort: high, modelClass: review }`,
      packedDefaults,
    ),
    { ok: false, error: { code: "duplicate_profile", line: 20 } },
  );
});

// Why: the stored patch and its digest must stay unchanged, even for an empty map.
test("a legacy empty map uses the same review defaults without rewriting the patch", () => {
  const empty = parseProject(`${reviewFile}\n  "project.bindings.{role}": {}`);
  assert.deepEqual(empty.bindings, parseProject(reviewFile).bindings);
  assert.deepEqual(empty.settings["project.bindings.{role}"], {});
});

// Why: projects share the owner's layer and setup patches it by ID.
test("keep another project's profile when resolving the file", () => {
  const other = { provider: "claude", model: "other", effort: "low", modelClass: "coding" } as const;
  const user = { revision: 3, values: { "user.model_profiles.{id}": { other } } };
  const project = parseProject(reviewFile, { ...packedDefaults, layers: { user } });
  assert.deepEqual(project.values["user.model_profiles.{id}"], { other, ...project.profiles });
});

for (const [name, text, code, line] of [
  ["non-mapping profiles", `${reviewFile}\nprofiles: []`, "invalid_profiles", 19],
  ["invalid profile identifier", `${reviewFile}\nprofiles:\n  /hidden: {}`, "invalid_profile", 20],
  ["primary ID collision", `${reviewFile}\nprofiles:\n  default: {}`, "duplicate_profile", 20],
  [
    "review ID collision",
    `${reviewFile}\nprofiles:\n  default-review: { provider: codex, model: test, effort: high, modelClass: review }`,
    "duplicate_profile",
    20,
  ],
  [
    "unknown field inside a profile",
    `${reviewFile}\nprofiles:\n  sol:\n    provider: codex\n    model: gpt-6.2-sol\n    effort: low\n    modelClass: coding\n    extra: hidden`,
    "unknown_key",
    25,
  ],
  [
    "unsupported provider in profiles",
    `${reviewFile}\nprofiles:\n  sol:\n    provider: agy\n    model: gemini-test\n    effort: low\n    modelClass: coding`,
    "unsupported_provider",
    21,
  ],
  [
    "invalid modelClass in profiles",
    `${reviewFile}\nprofiles:\n  sol:\n    provider: codex\n    model: gpt-6.2-sol\n    effort: low\n    modelClass: wrong`,
    "invalid_model_class",
    24,
  ],
  ["role modelClass mismatch", bound.replace("[astra]", "[default]"), "model_class_mismatch", 22],
  ["duplicate in chain", bound.replace("[default]", "[default, default]"), "duplicate_profile", 20],
  ["unknown profile in chain", bound.replace("[default]", "[missing]"), "unknown_profile", 20],
  [
    "missing active role in binding map",
    `${reviewFile}\n  "project.bindings.{role}":\n    lead: { chain: [default] }`,
    "missing_validator_binding",
    19,
  ],
  [
    "unsatisfiable provider diversity",
    bound.replace("provider: codex", "provider: claude"),
    "unsatisfiable_diversity",
    23,
  ],
  ["distinction from an inactive role", bound.replace("from: lead", "from: researcher"), "inactive_distinction", 23],
] as const) {
  // Why: malformed profiles, colliding or repeated profile IDs, bad model classes, unbound active roles and impossible diversity must fail at their source line without echoing file values.
  test(`reject ${name}`, () => {
    const parsed = parseProjectFile(text, packedDefaults);
    assert.deepEqual(parsed, { ok: false, error: { code, line } });
    // Unlike the YAML reader, the standalone reader has no line numbers. Raw keys must stay private.
    assert.deepEqual(readProjectProfiles(parse(text), { roles, workTypes }), { ok: false, error: { code } });
  });
}
