// The settings catalogue: its checks directly and through the contracts CLI, and the generated settings types and
// validators through the package entry. A value the typecheck must reject is the value of an invalid
// fixture, which the fixtures gate proves the generated validator rejects: one case, both outputs.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { parse } from "yaml";
import { settingsCheck } from "../scripts/generate.ts";
import {
  compareDurations,
  compareSettings,
  type FixedDefaultSettingsKey,
  type MemberDefaultSettingsKey,
  type PolicyKey,
  type PolicyWidenDelta,
  type SetSettingsKey,
  type SettingsDefaultSource,
  type SettingsKey,
  type SettingsKeyMeta,
  type SettingsMemberValue,
  type SettingsPatchFor,
  type SettingsPatchForMachine,
  type SettingsPatchForProject,
  type SettingsPatchForRole,
  type SettingsPatchForSession,
  type SettingsPatchForStage,
  type SettingsPatchForUser,
  type SettingsPatchForWorkType,
  type SettingsSetPath,
  type SettingsValues,
  type SettingsWriteCommand,
  type SourcedSettingsKey,
  settingsApplyPoint,
  settingsDefaultSources,
  settingsDefaults,
  settingsKeyMeta,
  settingsMemberDefaults,
  settingsSetPaths,
  type TemplateSettingsKey,
  validateCommandId,
  validatePolicyWidenDelta,
  validateSettingsPatchForMachine,
  validateSettingsPatchForProject,
  validateSettingsPatchForRole,
  validateSettingsPatchForSession,
  validateSettingsPatchForStage,
  validateSettingsPatchForUser,
  validateSettingsPatchForWorkType,
  validateSettingsValues,
  validateSettingsWriteCommand,
  type WidenablePolicyKey,
} from "../src/index.ts";

const PACKAGE = resolve(import.meta.dirname, "..");
const CLI = join(PACKAGE, "scripts", "cli.ts");
const NEGATIVE = join(PACKAGE, "fixtures", "negative", "settings");
const INVALID = join(PACKAGE, "fixtures", "invalid", "settings");

function isRecord(v: unknown): v is Readonly<Record<string, unknown>> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** The value of fixtures/invalid/settings/<schema>/<name>.json, which the gate requires the schema to reject. */
function rejected(schema: string, name: string): unknown {
  const parsed: unknown = JSON.parse(readFileSync(join(INVALID, schema, `${name}.json`), "utf8"));
  assert.ok(isRecord(parsed) && parsed.rejectedBy === "schema", `${schema}/${name}`);
  return parsed.value;
}

function rules(root: string): { code: number | null; rules: string[] } {
  const r = spawnSync(process.execPath, [CLI, "check", "--only", "settings", "--root", root, "--json"], {
    encoding: "utf8",
  });
  const parsed: unknown = JSON.parse(r.stdout);
  assert.ok(isRecord(parsed) && Array.isArray(parsed.findings), r.stdout);
  return { code: r.status, rules: parsed.findings.map((f: unknown) => (isRecord(f) ? String(f.rule) : "")) };
}

// Why: each catalogue rule (the catalogue checks and the load rules) fails its own fixture, alone, so a rule that never
// fires, or fires on its neighbours' fixtures, is caught.
test("each settings rule fails its own fixture and nothing else", () => {
  const dirs = readdirSync(NEGATIVE).sort();
  assert.deepEqual([...new Set(dirs.map((d) => d.split(".")[0]))].sort(), [
    "apply-condition",
    "apply-kind",
    "constraint",
    "default-form",
    "default-type",
    "key-unique",
    "layer-range",
    "meta-schema",
    "parse",
    "pattern-invalid",
    "policy-machine",
    "ref-unresolved",
    "template-params",
    "widenable",
  ]);
  assert.deepEqual(rules(join(NEGATIVE, "parse")), { code: 1, rules: ["parse"] });
  for (const dir of dirs) {
    const found = settingsCheck(join(NEGATIVE, dir));
    assert.deepEqual(
      found.map((f) => [f.check, f.rule]),
      [["settings", dir.split(".")[0]]],
      dir,
    );
  }
});

// Why: the design's write failures ("layer above max_layer", "policy key at machine", a widening below
// project) must be type errors and validator rejections alike; a patch the type accepts must pass the
// validator.
test("the patch types and the patch validators accept and reject the same patches", () => {
  const machine: SettingsPatchForMachine = {
    "session.skills": ["code-review"],
    "machine.parallelism.max_sessions": 20,
    "machine.parallelism.provider.codex": null,
    "work_type.{id}.loop_caps.{edge}": { "bug.fix": 4 },
  };
  assert.equal(validateSettingsPatchForMachine(machine), true);

  // @ts-expect-error a policy key is not settable at the machine layer
  const policyAtMachine: SettingsPatchForMachine = { "policy.preset": "observe" };
  assert.deepEqual(policyAtMachine, rejected("SettingsPatchForMachine", "policy-key"));

  // @ts-expect-error machine settings cannot grant session tools
  const toolsAtMachine: SettingsPatchForMachine = { "session.tools": ["pipeline_read"] };
  assert.deepEqual(toolsAtMachine, rejected("SettingsPatchForMachine", "session-tools"));

  // @ts-expect-error items.max_lineage_depth has max_layer project, below stage
  const aboveMaxLayer: SettingsPatchForStage = { "items.max_lineage_depth": 5 };
  assert.deepEqual(aboveMaxLayer, rejected("SettingsPatchForStage", "above-max-layer"));

  // @ts-expect-error the value is not one of the key's members
  const wrongValue: SettingsPatchForProject = { "research.sensitive_web": "anything" };
  assert.deepEqual(wrongValue, rejected("SettingsPatchForProject", "wrong-type"));

  const widening = rejected("SettingsPatchForUser", "widen-below-project");
  assert.ok(isRecord(widening));
  // @ts-expect-error policy.widen.{ruleId} has min_layer project: only a project widens
  const widenAtUser: SettingsPatchForUser = { "policy.widen.{ruleId}": widening["policy.widen.{ruleId}"] };
  assert.deepEqual(widenAtUser, widening);

  const byLayer: SettingsPatchFor<"stage"> = { "leases.max_wait_hold": "2h" };
  assert.equal(validateSettingsPatchForStage(byLayer), true);

  const projectConfig: SettingsPatchForProject = { "project.configuration": "cfg-1" };
  assert.equal(validateSettingsPatchForProject(projectConfig), true);

  // @ts-expect-error project.configuration has min_layer project, above machine
  const configAtMachine: SettingsPatchForMachine = { "project.configuration": "cfg-1" };
  assert.deepEqual(configAtMachine, rejected("SettingsPatchForMachine", "project-configuration"));
  assert.equal(validateSettingsPatchForMachine(configAtMachine), false);

  // @ts-expect-error project.configuration has min_layer project, above user
  const configAtUser: SettingsPatchForUser = { "project.configuration": "cfg-1" };
  assert.deepEqual(configAtUser, rejected("SettingsPatchForUser", "project-configuration"));
  assert.equal(validateSettingsPatchForUser(configAtUser), false);

  // @ts-expect-error project.configuration has max_layer project, below work_type
  const configAtWorkType: SettingsPatchForWorkType = { "project.configuration": "cfg-1" };
  assert.deepEqual(configAtWorkType, rejected("SettingsPatchForWorkType", "project-configuration"));
  assert.equal(validateSettingsPatchForWorkType(configAtWorkType), false);

  // @ts-expect-error project.configuration has max_layer project, below role
  const configAtRole: SettingsPatchForRole = { "project.configuration": "cfg-1" };
  assert.equal(validateSettingsPatchForRole(configAtRole), false);

  // @ts-expect-error project.configuration has max_layer project, below stage
  const configAtStage: SettingsPatchForStage = { "project.configuration": "cfg-1" };
  assert.equal(validateSettingsPatchForStage(configAtStage), false);

  // @ts-expect-error project.configuration has max_layer project, below session
  const configAtSession: SettingsPatchForSession = { "project.configuration": "cfg-1" };
  assert.equal(validateSettingsPatchForSession(configAtSession), false);

  const userSwitches: SettingsPatchForUser = {
    "auth.allow_token_in_sandbox.claude": true,
    "auth.allow_token_in_sandbox.codex": false,
    "auth.allow_token_in_sandbox.agy": null,
    "decide.hosted.enabled": true,
  };
  assert.equal(validateSettingsPatchForUser(userSwitches), true);

  // @ts-expect-error auth.allow_token_in_sandbox.claude has min_layer user, above machine
  const tokenAtMachine: SettingsPatchForMachine = { "auth.allow_token_in_sandbox.claude": true };
  assert.deepEqual(tokenAtMachine, rejected("SettingsPatchForMachine", "token-in-sandbox"));
  assert.equal(validateSettingsPatchForMachine(tokenAtMachine), false);
  assert.equal(validateSettingsPatchForMachine({ "auth.allow_token_in_sandbox.codex": true }), false);
  assert.equal(validateSettingsPatchForMachine({ "auth.allow_token_in_sandbox.agy": true }), false);

  // @ts-expect-error decide.hosted.enabled has min_layer user, above machine
  const hostedAtMachine: SettingsPatchForMachine = { "decide.hosted.enabled": true };
  assert.deepEqual(hostedAtMachine, rejected("SettingsPatchForMachine", "hosted-decisions"));
  assert.equal(validateSettingsPatchForMachine(hostedAtMachine), false);

  // @ts-expect-error auth.allow_token_in_sandbox.claude has max_layer user, below project
  const tokenAtProject: SettingsPatchForProject = { "auth.allow_token_in_sandbox.claude": true };
  assert.deepEqual(tokenAtProject, rejected("SettingsPatchForProject", "token-in-sandbox"));
  assert.equal(validateSettingsPatchForProject(tokenAtProject), false);

  // @ts-expect-error decide.hosted.enabled has max_layer user, below project
  const hostedAtProject: SettingsPatchForProject = { "decide.hosted.enabled": true };
  assert.deepEqual(hostedAtProject, rejected("SettingsPatchForProject", "hosted-decisions"));
  assert.equal(validateSettingsPatchForProject(hostedAtProject), false);
});

// Why: a widening delta's baseline and target must have the widened key's own type, and only the
// keys the catalogue marks widenable may be widened.
test("PolicyWidenDelta types its values by the target key", () => {
  const delta: PolicyWidenDelta = {
    widen: true,
    targetKey: "research.sensitive_web",
    fromBaseline: "release",
    toValue: "trusted_origins",
    reason: "one vetted origin",
    citationRef: "cite-1",
  };
  assert.equal(validatePolicyWidenDelta(delta), true);

  // @ts-expect-error toValue has the type of research.release.max_bytes, not of research.sensitive_web
  const mistyped: PolicyWidenDelta = { ...delta, toValue: 5000 };
  const otherValue = rejected("PolicyWidenDelta", "value-of-other-key");
  assert.ok(isRecord(otherValue));
  assert.deepEqual([mistyped.targetKey, mistyped.toValue], [otherValue.targetKey, otherValue.toValue]);

  // @ts-expect-error policy.hard_deny is not widenable
  const notWidenable: WidenablePolicyKey = "policy.hard_deny";
  const other = rejected("PolicyWidenDelta", "not-widenable");
  assert.ok(isRecord(other));
  assert.equal(notWidenable, other.targetKey);
});

test("the pending delegation setting requires owner step-up when published", () => {
  const catalogue: unknown = parse(readFileSync(join(PACKAGE, "settings/keys.yaml"), "utf8"));
  assert.ok(isRecord(catalogue) && Array.isArray(catalogue.keys));
  const delegation = catalogue.keys.filter(isRecord).find((entry) => entry.key === "project.delegation");
  assert.equal(delegation?.widen_gate, "t3");
});

// Why: these attributes are design decisions the generated metadata must carry exactly; a slip would
// let a project widen without step-up or loosen a live session's outage window.
test("the key metadata carries the design's gates and apply points", () => {
  assert.equal(settingsKeyMeta["research.sensitive_web"].widenGate, "t3");
  assert.deepEqual(settingsKeyMeta["policy.cache_max_age"].apply, {
    tighten: ["immediate"],
    loosen: ["next_session"],
  });
  assert.equal(settingsKeyMeta["policy.cache_max_age"].maxLayer, "user");
  assert.equal(settingsKeyMeta["policy.widen.{ruleId}"].machineSettable, false);
  assert.equal(settingsKeyMeta["policy.widen.{ruleId}"].minLayer, "project");
  assert.equal(settingsKeyMeta["auth.allow_token_in_sandbox.claude"].widenGate, "t3_citation");
  assert.equal(settingsKeyMeta["auth.allow_token_in_sandbox.claude"].minLayer, "user");
  assert.equal(settingsKeyMeta["auth.allow_token_in_sandbox.codex"].minLayer, "user");
  assert.equal(settingsKeyMeta["auth.allow_token_in_sandbox.agy"].minLayer, "user");
  assert.equal(settingsKeyMeta["decide.hosted.enabled"].minLayer, "user");
  assert.deepEqual(settingsKeyMeta["project.configuration"], {
    merge: "override",
    maxLayer: "project",
    minLayer: "project",
    widenGate: "t3",
    machineSettable: true,
    apply: { at: "next_session" },
  });
});

// Why: a key proposed but not yet approved must not become a contract that producers can send or
// consumers must handle; the catalogue still checks it.
test("a pending key is checked but not published", () => {
  assert.equal(Object.hasOwn(settingsKeyMeta, "contracts.retry_horizon"), false);
  // @ts-expect-error contracts.retry_horizon is pending, so no patch accepts it
  const pending: SettingsPatchForMachine = { "contracts.retry_horizon": "7d" };
  assert.deepEqual(pending, rejected("SettingsPatchForMachine", "pending-key"));
});

// Why: project.skills.follow takes effect at the next stage, or at the next session when runtimes
// resolve per session; a consumer that always waits for the stage applies it late.
test("a conditional apply point follows the value it depends on", () => {
  assert.equal(settingsApplyPoint("project.skills.follow", { "runtime.resolve_at": "stage" }), "next_stage");
  assert.equal(settingsApplyPoint("project.skills.follow", { "runtime.resolve_at": "session" }), "next_session");
  assert.equal(settingsApplyPoint("runtime.resolve_at", { "runtime.resolve_at": "session" }), "new_items");
  // Ordered keys apply a tightening and a loosening at different points, so they have no single point.
  assert.equal(settingsApplyPoint("policy.cache_max_age", { "runtime.resolve_at": "stage" }), undefined);
});

// Why: Biome skips a file over 1 MiB, so an oversized validator module goes unformatted and unlinted.
test("each settings validator module stays under 1 MiB", () => {
  const validators = join(PACKAGE, "generated", "validators");
  for (const file of readdirSync(validators).filter((name) => /^settings(?:-.*)?\.js$/.test(name))) {
    const size = statSync(join(validators, file)).size;
    assert.ok(size < 1024 * 1024, `${file} is ${size} bytes`);
  }
});

// Why: a write that touches a gated key must carry its step-up proof (t3) and owner grant
// (t3_citation), the user layer is the reserved "_instance" scope, and a union_deny key is never unset;
// a command that skips any of these must fail the type and the validator alike.
test("a settings write carries the credentials and scope its keys and layer require", () => {
  const commandId: unknown = "cmd-1";
  assert.ok(validateCommandId(commandId));
  const head = { commandId, layer: "project", scopeId: "p-1", expectedRevision: 3 } as const;
  const ok: SettingsWriteCommand = { ...head, patch: { "spend.warn_thresholds": [0.5, 1, 2] } };
  assert.equal(ok.layer, "project");

  // @ts-expect-error research.sensitive_web has widen gate t3, so the write needs stepUpProof
  const noStepUp: SettingsWriteCommand = { ...head, patch: { "research.sensitive_web": "deny" } };
  assert.deepEqual(noStepUp, rejected("SettingsWriteCommand", "t3-without-step-up"));

  const citation = rejected("SettingsWriteCommand", "citation-key-with-proof-only");
  // @ts-expect-error project.ship_gate.policy has widen gate t3_citation, so the write also needs privilegedGrantRef
  const proofOnly: SettingsWriteCommand = {
    ...head,
    patch: { "project.ship_gate.policy": "two_way_auto" },
    stepUpProof: "stepup-1",
  };
  assert.deepEqual(proofOnly, citation);

  // @ts-expect-error the user layer's scope is "_instance"
  const userScope: SettingsWriteCommand = { ...head, layer: "user", patch: { "user.parallelism.global_max": 10 } };
  assert.deepEqual(userScope, rejected("SettingsWriteCommand", "user-scope-not-instance"));

  // @ts-expect-error policy.hard_deny merges by union_deny, so it cannot be unset
  const unsetDeny: SettingsPatchForProject = { "policy.hard_deny": null };
  assert.deepEqual(unsetDeny, rejected("SettingsPatchForProject", "unset-hard-deny"));

  // @ts-expect-error project.configuration has widen gate t3, so the write needs stepUpProof
  const configNoStepUp: SettingsWriteCommand = { ...head, patch: { "project.configuration": "cfg-1" } };
  assert.deepEqual(configNoStepUp, rejected("SettingsWriteCommand", "project-configuration-without-step-up"));
  assert.equal(validateSettingsWriteCommand(configNoStepUp), false);
  assert.equal(
    validateSettingsWriteCommand({ ...head, patch: { "project.configuration": "cfg-1" }, stepUpProof: "stepup-1" }),
    true,
  );
});

type AssertExact<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

const EXPECTED_POLICY_KEYS = [
  "session.tools",
  "policy.preset",
  "policy.hard_deny",
  "policy.protected_paths",
  "policy.approval.action_ttl",
  "policy.cache_max_age",
  "policy.approval.t2_quorum_allowed",
  "approvals.approver",
  "approvals.structured_facts_model",
  "project.ship_gate.policy",
  "project.boundary",
  "project.trust.sources",
  "taint.pinned_dependencies",
  "ci.tainted_mode",
  "project.ci.runners",
  "research.sensitive_web",
  "research.release.max_bytes",
  "research.trusted_origins",
  "policy.research.mode",
  "secrets.on_detect",
  "project.knowledge.shared_scopes",
  "policy.widen.{ruleId}",
] as const;

type ExpectedPolicyKey = (typeof EXPECTED_POLICY_KEYS)[number];

// Why: adding operational project selection and bounding user-only privileged switches must keep
// PolicyKey unchanged (including policy.widen.{ruleId}) so policyHash projection and policy
// compilation do not drift.
test("PolicyKey keeps the exact policy projection including policy.widen.{ruleId}", () => {
  const exact: AssertExact<PolicyKey, ExpectedPolicyKey> = true;
  assert.equal(exact, true);

  const allKeys = Object.keys(settingsKeyMeta).filter((k): k is SettingsKey => Object.hasOwn(settingsKeyMeta, k));
  const projected = allKeys.filter((k) => !settingsKeyMeta[k].machineSettable);
  assert.deepEqual(projected, EXPECTED_POLICY_KEYS);
});

// Why: resolvers need shipped fixed defaults, open-map member defaults and external default sources
// as typed runtime data so no consumer reads keys.yaml or copies catalogue defaults.
test("the emitter exposes typed fixed defaults, member defaults and default source selectors", () => {
  const partitionExact: AssertExact<SettingsKey, FixedDefaultSettingsKey | SourcedSettingsKey | TemplateSettingsKey> =
    true;
  const fixedDisjointSourced: AssertExact<Extract<FixedDefaultSettingsKey, SourcedSettingsKey>, never> = true;
  const fixedDisjointTemplate: AssertExact<Extract<FixedDefaultSettingsKey, TemplateSettingsKey>, never> = true;
  const memberSubsetTemplate: AssertExact<Exclude<MemberDefaultSettingsKey, TemplateSettingsKey>, never> = true;
  const memberDisjointSourced: AssertExact<Extract<MemberDefaultSettingsKey, SourcedSettingsKey>, never> = true;
  assert.deepEqual(
    [partitionExact, fixedDisjointSourced, fixedDisjointTemplate, memberSubsetTemplate, memberDisjointSourced],
    [true, true, true, true, true],
  );

  assert.equal(settingsDefaults["project.configuration"], "empty");
  assert.equal(settingsDefaults["machine.parallelism.provider.claude"], 6);
  assert.equal(settingsDefaults["machine.parallelism.provider.codex"], 4);
  assert.equal(settingsDefaults["machine.parallelism.provider.agy"], 4);
  assert.equal(settingsDefaults["auth.allow_token_in_sandbox.claude"], false);
  assert.equal(settingsDefaults["decide.hosted.enabled"], false);
  assert.equal(settingsDefaults["policy.preset"], "supervised");
  assert.deepEqual(settingsDefaults["spend.hard_cap"], { variant: "off" });
  assert.equal(settingsApplyPoint("project.skills.follow", settingsDefaults), "next_stage");

  const defaultsFixture: unknown = JSON.parse(
    readFileSync(join(PACKAGE, "fixtures/valid/settings/SettingsValues/defaults.json"), "utf8"),
  );
  assert.ok(isRecord(defaultsFixture) && isRecord(defaultsFixture.value));
  for (const [key, value] of Object.entries(settingsDefaults)) {
    assert.deepEqual(value, defaultsFixture.value[key], key);
  }

  const chainDefault: SettingsMemberValue<"decide.chains.{kind}"> = settingsMemberDefaults["decide.chains.{kind}"];
  assert.deepEqual(chainDefault, ["local"]);
  assert.deepEqual(settingsMemberDefaults, {
    "project.work_types.{id}.pack_version": "latest-promoted",
    "pack.work_type.{id}.migrate_in_flight": "never",
    "promotion.strategy.{kind}": "all_at_once",
    "decide.chains.{kind}": ["local"],
  });

  const expectedSources: Readonly<Record<SourcedSettingsKey, SettingsDefaultSource>> = {
    "project.skills.source": "pack",
    "work_type.{id}.loop_caps.{edge}": "pack",
    "session.skills": "pack",
    "session.tools": "pack",
    "machine.providers.claude": "host",
    "machine.providers.codex": "host",
    "machine.providers.agy": "host",
    "machine.capabilities": "host",
    "project.bindings.{role}": "pack",
    "policy.hard_deny": "pack",
    "project.boundary": "project",
    "project.trust.sources": "pack",
    "artifacts.root": "host",
    "decide.local.endpoint": "host",
    "decide.local.model": "host",
    "decide.thresholds.{kind}": "pack",
  };
  assert.deepEqual(settingsDefaultSources, expectedSources);
  const isSourced = (k: SettingsKey): k is SourcedSettingsKey => Object.hasOwn(settingsDefaultSources, k);
  for (const key of Object.keys(settingsKeyMeta).filter((k): k is SettingsKey => Object.hasOwn(settingsKeyMeta, k))) {
    const meta: SettingsKeyMeta = settingsKeyMeta[key];
    assert.equal(meta.defaultSource, isSourced(key) ? settingsDefaultSources[key] : undefined, key);
  }

  const emptyMaps: { readonly [K in TemplateSettingsKey]: SettingsValues[K] } = {
    "project.work_types.{id}.pack_version": {},
    "pack.work_type.{id}.migrate_in_flight": {},
    "promotion.strategy.{kind}": {},
    "work_type.{id}.loop_caps.{edge}": {},
    "user.model_profiles.{id}": {},
    "project.bindings.{role}": {},
    "decide.chains.{kind}": {},
    "decide.thresholds.{kind}": {},
    "policy.widen.{ruleId}": {},
  };
  const sourcedFixed: { readonly [K in Exclude<SourcedSettingsKey, TemplateSettingsKey>]: SettingsValues[K] } = {
    "project.skills.source": "core-source",
    "session.skills": ["code-review"],
    "session.tools": ["pipeline_read"],
    "machine.providers.claude": { adapter: "claude", image: "registry.example/claude:1" },
    "machine.providers.codex": { adapter: "codex", image: "registry.example/codex:1" },
    "machine.providers.agy": { adapter: "agy", image: "registry.example/agy:1" },
    "machine.capabilities": [],
    "policy.hard_deny": ["core-floor"],
    "project.boundary": [],
    "project.trust.sources": ["owner-channel"],
    "artifacts.root": "/srv/factory/projects",
    "decide.local.endpoint": "http://127.0.0.1:8080",
    "decide.local.model": "example-model",
  };
  const assembled: SettingsValues = { ...emptyMaps, ...settingsDefaults, ...sourcedFixed };
  assert.equal(validateSettingsValues(assembled), true);
});

type ExpectedSetSettingsKey =
  | "channel.spawn_on_ask"
  | "project.channel.steer_from_roles"
  | "session.skills"
  | "session.tools"
  | "machine.capabilities"
  | "policy.hard_deny"
  | "policy.protected_paths"
  | "project.boundary"
  | "project.trust.sources"
  | "project.ci.runners"
  | "research.trusted_origins"
  | "project.knowledge.shared_scopes";

// Why: canonical snapshot and policy digests sort declared sets while keeping chains and ordered
// lists intact, so runtime metadata must distinguish every set-valued path from ordered arrays.
test("the emitter exposes every set-valued path while excluding ordered lists and chains", () => {
  const exactSetKeys: AssertExact<SetSettingsKey, ExpectedSetSettingsKey> = true;
  assert.equal(exactSetKeys, true);

  const widenTargets = [
    "project.boundary",
    "project.trust.sources",
    "project.ci.runners",
    "research.trusted_origins",
    "project.knowledge.shared_scopes",
  ] as const;
  const expectedPaths: readonly SettingsSetPath[] = [
    ["channel.spawn_on_ask"],
    ["project.channel.steer_from_roles"],
    ["session.skills"],
    ["session.tools"],
    ["machine.capabilities"],
    ["project.placement", "require"],
    ["policy.hard_deny"],
    ["policy.protected_paths"],
    ["project.boundary"],
    ["project.trust.sources"],
    ["project.ci.runners"],
    ["research.trusted_origins"],
    ["project.knowledge.shared_scopes"],
    ...widenTargets.flatMap((equals): readonly SettingsSetPath[] => [
      ["policy.widen.{ruleId}", { map: "*" }, { when: "targetKey", equals }, "fromBaseline"],
      ["policy.widen.{ruleId}", { map: "*" }, { when: "targetKey", equals }, "toValue"],
    ]),
  ];
  assert.deepEqual(settingsSetPaths, expectedPaths);
});

// Why: consumers outside contracts need the derived schema itself without loading a validator.
test("the snapshot apply point is published as schema data", () => {
  const schema: unknown = JSON.parse(
    readFileSync(join(PACKAGE, "generated/schemas/settings/SettingsApplyPoint.schema.json"), "utf8"),
  );
  assert.ok(isRecord(schema));
  assert.equal(schema.$id, "urn:factory:settings:SettingsApplyPoint:1");
  assert.ok(Array.isArray(schema.enum) && schema.enum.length > 0);
});

// Why: resolvers spread or read exported defaults; if nested arrays or objects were mutable, one
// consumer mutating a resolved value would corrupt the catalogue defaults for every other consumer.
test("exported defaults and member defaults are deeply frozen", () => {
  assert.equal(Object.isFrozen(settingsDefaults), true);
  assert.equal(Object.isFrozen(settingsDefaults["policy.protected_paths"]), true);
  assert.equal(Object.isFrozen(settingsDefaults["user.release.canary_scope"]), true);
  assert.equal(Object.isFrozen(settingsDefaults["user.release.canary_scope"].work_types), true);
  assert.equal(Object.isFrozen(settingsMemberDefaults), true);
  assert.equal(Object.isFrozen(settingsMemberDefaults["decide.chains.{kind}"]), true);

  const values = { ...settingsDefaults };
  const before = [...settingsDefaults["policy.protected_paths"]];
  assert.throws(() => values["policy.protected_paths"].splice(0), TypeError);
  assert.deepEqual(settingsDefaults["policy.protected_paths"], before);

  const memberBefore = [...settingsMemberDefaults["decide.chains.{kind}"]];
  assert.throws(() => settingsMemberDefaults["decide.chains.{kind}"].push("hosted"), TypeError);
  assert.deepEqual(settingsMemberDefaults["decide.chains.{kind}"], memberBefore);
});

// Why: structural typing skips excess-property checks on variables; optional never properties ensure
// forbidden layer keys and proof-gated keys without proofs are still type errors through variables.
test("patch and command types reject forbidden keys and missing proofs through variables", () => {
  const commandId: unknown = "cmd-var-1";
  assert.ok(validateCommandId(commandId));
  const head = { commandId, layer: "project", scopeId: "p-1", expectedRevision: 1 } as const;

  const machineWithHosted = { "machine.parallelism.max_sessions": 5, "decide.hosted.enabled": true };
  // @ts-expect-error decide.hosted.enabled is forbidden at machine even through an intermediate variable
  const forbiddenViaVar: SettingsPatchForMachine = machineWithHosted;
  assert.equal(validateSettingsPatchForMachine(forbiddenViaVar), false);

  const projectWithConfig = { "spend.warn_thresholds": [0.5, 1, 2], "project.configuration": "cfg-1" };
  // @ts-expect-error project.configuration needs stepUpProof even through an intermediate variable
  const missingStepUpViaVar: SettingsWriteCommand = { ...head, patch: projectWithConfig };
  assert.equal(validateSettingsWriteCommand(missingStepUpViaVar), false);

  const projectWithCitation = {
    "spend.warn_thresholds": [0.5, 1, 2],
    "project.ship_gate.policy": "two_way_auto" as const,
  };
  // @ts-expect-error project.ship_gate.policy needs privilegedGrantRef even through an intermediate variable
  const missingGrantViaVar: SettingsWriteCommand = { ...head, patch: projectWithCitation, stepUpProof: "stepup-1" };
  assert.equal(validateSettingsWriteCommand(missingGrantViaVar), false);
});

// Why: every consumer reads strictness here; a guess where two values have no order, or a rounded duration, would let
// a wider value pass as the stricter one.
test("compareSettings orders what is ordered and says why when no value satisfies both", () => {
  const at = (key: Parameters<typeof compareSettings>[0], from: unknown, to: unknown) => compareSettings(key, from, to);
  assert.deepEqual(at("ci.tainted_mode", "after_approval", "restricted_runner"), {
    relation: "incomparable",
    meet: "deny",
  });
  assert.deepEqual(at("policy.research.mode", "code_only", "web_only"), {
    relation: "incomparable",
    conflict: "no_common_value",
  });
  assert.deepEqual(at("project.boundary", ["a", "b"], ["b", "c"]), { relation: "mixed", meet: ["b"] });
  assert.deepEqual(at("policy.approval.action_ttl", { t2: "1h", t3: "1m" }, { t2: "60m", t3: "2m" }), {
    relation: "looser",
    meet: { t2: "60m", t3: "1m" },
  });
  assert.deepEqual(compareDurations("9007199254740993ms", "9007199254740992ms"), {
    relation: "tighter",
    meet: "9007199254740992ms",
  });
  assert.deepEqual(compareDurations("2mo", "1mo"), { relation: "tighter", meet: "1mo" });
  for (const [key, from, to, conflict] of [
    ["leases.max_wait_hold", "1mo", "30d", "duration_conflict"],
    ["reconcile.interval", "5m", "0s", "duration_conflict"],
    ["reconcile.interval", "5m", "9007199254740992ms", "duration_conflict"],
    ["spend.hard_cap", { variant: "off" }, { variant: "tokens" }, "unit_conflict"],
    ["policy.preset", "standard", "Standard", "invalid_value"],
    ["project.parallelism.per_item", 1, Number.NaN, "invalid_value"],
    ["project.boundary", ["a"], "a", "invalid_value"],
    ["user.release.promote_after", {}, null, "invalid_value"],
  ] as const)
    assert.deepEqual(at(key, from, to), { relation: "incomparable", conflict }, `${key} ${JSON.stringify(to)}`);
});
