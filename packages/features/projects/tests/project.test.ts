import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { validateCommonPackDefaults, validatePolicyPreset } from "@acharapakha/factory-contracts";
import type { ResolutionInputs } from "@acharapakha/factory-domain/settings";
import { parse } from "yaml";
import { parseProjectFile } from "../src/api/index.ts";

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
