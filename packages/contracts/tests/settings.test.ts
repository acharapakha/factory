// The settings catalogue: its checks directly, and the generated settings types and
// validators through the package entry. A value the typecheck must reject is the value of an invalid
// fixture, which the fixtures gate proves the generated validator rejects: one case, both outputs.
import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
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

const NEGATIVE = join(PACKAGE, "fixtures", "negative", "settings");
const INVALID = join(PACKAGE, "fixtures", "invalid", "settings");

function isRecord(v: unknown): v is Readonly<Record<string, unknown>> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** The value of fixtures/invalid/settings/<schema>/<name>.json, which the gate requires the schema to reject. */
function rejected(schema: string, name: string): unknown {
  const parsed: unknown = JSON.parse(readFileSync(join(INVALID, schema, `${name}.json`), "utf8"));
  if (!(isRecord(parsed) && parsed.rejectedBy === "schema")) expect.unreachable(`${schema}/${name}`);
  return parsed.value;
}

function rules(root: string): { code: number | null; rules: string[] } {
  const findings = settingsCheck(root);
  return { code: findings.length ? 1 : 0, rules: findings.map((f) => f.rule) };
}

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

describe("settings", () => {
  // Why: each catalogue rule (the catalogue checks and the load rules) fails its own fixture, alone, so a rule that never
  // fires, or fires on its neighbours' fixtures, is caught.
  it("each settings rule fails its own fixture and nothing else", () => {
    const dirs = readdirSync(NEGATIVE).sort();
    expect([...new Set(dirs.map((d) => d.split(".")[0]))].sort()).toStrictEqual([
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
    expect(rules(join(NEGATIVE, "parse"))).toStrictEqual({ code: 1, rules: ["parse"] });
    for (const dir of dirs) {
      const found = settingsCheck(join(NEGATIVE, dir));
      expect<unknown>(
        found.map((f) => [f.check, f.rule]),
        dir,
      ).toStrictEqual([["settings", dir.split(".")[0]]]);
    }
  });

  // Why: the design's write failures ("layer above max_layer", "policy key at machine", a widening below
  // project) must be type errors and validator rejections alike; a patch the type accepts must pass the
  // validator.
  it("the patch types and the patch validators accept and reject the same patches", () => {
    const machine: SettingsPatchForMachine = {
      "session.skills": ["code-review"],
      "machine.parallelism.max_sessions": 20,
      "machine.parallelism.provider.codex": null,
      "work_type.{id}.loop_caps.{edge}": { "bug.fix": 4 },
    };
    expect(validateSettingsPatchForMachine(machine)).toBe(true);

    // @ts-expect-error a policy key is not settable at the machine layer
    const policyAtMachine: SettingsPatchForMachine = { "policy.preset": "observe" };
    expect<unknown>(policyAtMachine).toStrictEqual(rejected("SettingsPatchForMachine", "policy-key"));

    // @ts-expect-error machine settings cannot grant session tools
    const toolsAtMachine: SettingsPatchForMachine = { "session.tools": ["pipeline_read"] };
    expect<unknown>(toolsAtMachine).toStrictEqual(rejected("SettingsPatchForMachine", "session-tools"));

    // @ts-expect-error items.max_lineage_depth has max_layer project, below stage
    const aboveMaxLayer: SettingsPatchForStage = { "items.max_lineage_depth": 5 };
    expect<unknown>(aboveMaxLayer).toStrictEqual(rejected("SettingsPatchForStage", "above-max-layer"));

    // @ts-expect-error the value is not one of the key's members
    const wrongValue: SettingsPatchForProject = { "research.sensitive_web": "anything" };
    expect<unknown>(wrongValue).toStrictEqual(rejected("SettingsPatchForProject", "wrong-type"));

    const widening = rejected("SettingsPatchForUser", "widen-below-project");
    if (!isRecord(widening)) expect.unreachable();
    // @ts-expect-error policy.widen.{ruleId} has min_layer project: only a project widens
    const widenAtUser: SettingsPatchForUser = { "policy.widen.{ruleId}": widening["policy.widen.{ruleId}"] };
    expect(widenAtUser).toStrictEqual(widening);

    const byLayer: SettingsPatchFor<"stage"> = { "leases.max_wait_hold": "2h" };
    expect(validateSettingsPatchForStage(byLayer)).toBe(true);

    const projectConfig: SettingsPatchForProject = { "project.configuration": "cfg-1" };
    expect(validateSettingsPatchForProject(projectConfig)).toBe(true);

    // @ts-expect-error project.configuration has min_layer project, above machine
    const configAtMachine: SettingsPatchForMachine = { "project.configuration": "cfg-1" };
    expect<unknown>(configAtMachine).toStrictEqual(rejected("SettingsPatchForMachine", "project-configuration"));
    expect(validateSettingsPatchForMachine(configAtMachine)).toBe(false);

    // @ts-expect-error project.configuration has min_layer project, above user
    const configAtUser: SettingsPatchForUser = { "project.configuration": "cfg-1" };
    expect<unknown>(configAtUser).toStrictEqual(rejected("SettingsPatchForUser", "project-configuration"));
    expect(validateSettingsPatchForUser(configAtUser)).toBe(false);

    // @ts-expect-error project.configuration has max_layer project, below work_type
    const configAtWorkType: SettingsPatchForWorkType = { "project.configuration": "cfg-1" };
    expect<unknown>(configAtWorkType).toStrictEqual(rejected("SettingsPatchForWorkType", "project-configuration"));
    expect(validateSettingsPatchForWorkType(configAtWorkType)).toBe(false);

    // @ts-expect-error project.configuration has max_layer project, below role
    const configAtRole: SettingsPatchForRole = { "project.configuration": "cfg-1" };
    expect(validateSettingsPatchForRole(configAtRole)).toBe(false);

    // @ts-expect-error project.configuration has max_layer project, below stage
    const configAtStage: SettingsPatchForStage = { "project.configuration": "cfg-1" };
    expect(validateSettingsPatchForStage(configAtStage)).toBe(false);

    // @ts-expect-error project.configuration has max_layer project, below session
    const configAtSession: SettingsPatchForSession = { "project.configuration": "cfg-1" };
    expect(validateSettingsPatchForSession(configAtSession)).toBe(false);

    const userSwitches: SettingsPatchForUser = {
      "auth.allow_token_in_sandbox.claude": true,
      "auth.allow_token_in_sandbox.codex": false,
      "auth.allow_token_in_sandbox.agy": null,
      "decide.hosted.enabled": true,
    };
    expect(validateSettingsPatchForUser(userSwitches)).toBe(true);

    // @ts-expect-error auth.allow_token_in_sandbox.claude has min_layer user, above machine
    const tokenAtMachine: SettingsPatchForMachine = { "auth.allow_token_in_sandbox.claude": true };
    expect<unknown>(tokenAtMachine).toStrictEqual(rejected("SettingsPatchForMachine", "token-in-sandbox"));
    expect(validateSettingsPatchForMachine(tokenAtMachine)).toBe(false);
    expect(validateSettingsPatchForMachine({ "auth.allow_token_in_sandbox.codex": true })).toBe(false);
    expect(validateSettingsPatchForMachine({ "auth.allow_token_in_sandbox.agy": true })).toBe(false);

    // @ts-expect-error decide.hosted.enabled has min_layer user, above machine
    const hostedAtMachine: SettingsPatchForMachine = { "decide.hosted.enabled": true };
    expect<unknown>(hostedAtMachine).toStrictEqual(rejected("SettingsPatchForMachine", "hosted-decisions"));
    expect(validateSettingsPatchForMachine(hostedAtMachine)).toBe(false);

    // @ts-expect-error auth.allow_token_in_sandbox.claude has max_layer user, below project
    const tokenAtProject: SettingsPatchForProject = { "auth.allow_token_in_sandbox.claude": true };
    expect<unknown>(tokenAtProject).toStrictEqual(rejected("SettingsPatchForProject", "token-in-sandbox"));
    expect(validateSettingsPatchForProject(tokenAtProject)).toBe(false);

    // @ts-expect-error decide.hosted.enabled has max_layer user, below project
    const hostedAtProject: SettingsPatchForProject = { "decide.hosted.enabled": true };
    expect<unknown>(hostedAtProject).toStrictEqual(rejected("SettingsPatchForProject", "hosted-decisions"));
    expect(validateSettingsPatchForProject(hostedAtProject)).toBe(false);
  });

  // Why: a widening delta's baseline and target must have the widened key's own type, and only the
  // keys the catalogue marks widenable may be widened.
  it("PolicyWidenDelta types its values by the target key", () => {
    const delta: PolicyWidenDelta = {
      widen: true,
      targetKey: "research.sensitive_web",
      fromBaseline: "release",
      toValue: "trusted_origins",
      reason: "one vetted origin",
      citationRef: "cite-1",
    };
    expect(validatePolicyWidenDelta(delta)).toBe(true);

    // @ts-expect-error toValue has the type of research.release.max_bytes, not of research.sensitive_web
    const mistyped: PolicyWidenDelta = { ...delta, toValue: 5000 };
    const otherValue = rejected("PolicyWidenDelta", "value-of-other-key");
    if (!isRecord(otherValue)) expect.unreachable();
    expect<unknown>([mistyped.targetKey, mistyped.toValue]).toStrictEqual([otherValue.targetKey, otherValue.toValue]);

    // @ts-expect-error policy.hard_deny is not widenable
    const notWidenable: WidenablePolicyKey = "policy.hard_deny";
    const other = rejected("PolicyWidenDelta", "not-widenable");
    if (!isRecord(other)) expect.unreachable();
    expect<unknown>(notWidenable).toBe(other.targetKey);
  });

  // Why: these attributes are design decisions the generated metadata must carry exactly; a slip would
  // let a project widen without step-up or loosen a live session's outage window.
  it("the key metadata carries the design's gates and apply points", () => {
    if (settingsKeyMeta["research.sensitive_web"].widenGate !== "t3") expect.unreachable();
    expect(settingsKeyMeta["policy.cache_max_age"].apply).toStrictEqual({
      tighten: ["immediate"],
      loosen: ["next_session"],
    });
    if (settingsKeyMeta["policy.cache_max_age"].maxLayer !== "user") expect.unreachable();
    if (settingsKeyMeta["policy.widen.{ruleId}"].machineSettable !== false) expect.unreachable();
    if (settingsKeyMeta["policy.widen.{ruleId}"].minLayer !== "project") expect.unreachable();
    if (settingsKeyMeta["auth.allow_token_in_sandbox.claude"].widenGate !== "t3_citation") expect.unreachable();
    if (settingsKeyMeta["auth.allow_token_in_sandbox.claude"].minLayer !== "user") expect.unreachable();
    if (settingsKeyMeta["auth.allow_token_in_sandbox.codex"].minLayer !== "user") expect.unreachable();
    if (settingsKeyMeta["auth.allow_token_in_sandbox.agy"].minLayer !== "user") expect.unreachable();
    if (settingsKeyMeta["decide.hosted.enabled"].minLayer !== "user") expect.unreachable();
    expect(settingsKeyMeta["project.configuration"]).toStrictEqual({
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
  it("a pending key is checked but not published", () => {
    expect(Object.hasOwn(settingsKeyMeta, "contracts.retry_horizon")).toBe(false);
    // @ts-expect-error contracts.retry_horizon is pending, so no patch accepts it
    const pending: SettingsPatchForMachine = { "contracts.retry_horizon": "7d" };
    expect<unknown>(pending).toStrictEqual(rejected("SettingsPatchForMachine", "pending-key"));
  });

  // Why: project.skills.follow takes effect at the next stage, or at the next session when runtimes
  // resolve per session; a consumer that always waits for the stage applies it late.
  it("a conditional apply point follows the value it depends on", () => {
    expect(settingsApplyPoint("project.skills.follow", { "runtime.resolve_at": "stage" })).toBe("next_stage");
    expect(settingsApplyPoint("project.skills.follow", { "runtime.resolve_at": "session" })).toBe("next_session");
    expect(settingsApplyPoint("runtime.resolve_at", { "runtime.resolve_at": "session" })).toBe("new_items");
    // Ordered keys apply a tightening and a loosening at different points, so they have no single point.
    expect(settingsApplyPoint("policy.cache_max_age", { "runtime.resolve_at": "stage" })).toBe(undefined);
  });

  // Why: Biome skips a file over 1 MiB, so an oversized validator module goes unformatted and unlinted.
  it("each settings validator module stays under 1 MiB", () => {
    const validators = join(PACKAGE, "generated", "validators");
    for (const file of readdirSync(validators).filter((name) => /^settings(?:-.*)?\.js$/.test(name))) {
      const size = statSync(join(validators, file)).size;
      if (!(size < 1024 * 1024)) expect.unreachable(`${file} is ${size} bytes`);
    }
  });

  // Why: a write that touches a gated key must carry its step-up proof (t3) and owner grant
  // (t3_citation), the user layer is the reserved "_instance" scope, and a union_deny key is never unset;
  // a command that skips any of these must fail the type and the validator alike.
  it("a settings write carries the credentials and scope its keys and layer require", () => {
    const commandId: unknown = "cmd-1";
    if (!validateCommandId(commandId)) expect.unreachable();
    const head = { commandId, layer: "project", scopeId: "p-1", expectedRevision: 3 } as const;
    const ok: SettingsWriteCommand = { ...head, patch: { "spend.warn_thresholds": [0.5, 1, 2] } };
    if (ok.layer !== "project") expect.unreachable();

    // @ts-expect-error research.sensitive_web has widen gate t3, so the write needs stepUpProof
    const noStepUp: SettingsWriteCommand = { ...head, patch: { "research.sensitive_web": "deny" } };
    expect<unknown>(noStepUp).toStrictEqual(rejected("SettingsWriteCommand", "t3-without-step-up"));

    const citation = rejected("SettingsWriteCommand", "citation-key-with-proof-only");
    // @ts-expect-error project.ship_gate.policy has widen gate t3_citation, so the write also needs privilegedGrantRef
    const proofOnly: SettingsWriteCommand = {
      ...head,
      patch: { "project.ship_gate.policy": "two_way_auto" },
      stepUpProof: "stepup-1",
    };
    expect<unknown>(proofOnly).toStrictEqual(citation);

    // @ts-expect-error the user layer's scope is "_instance"
    const userScope: SettingsWriteCommand = { ...head, layer: "user", patch: { "user.parallelism.global_max": 10 } };
    expect<unknown>(userScope).toStrictEqual(rejected("SettingsWriteCommand", "user-scope-not-instance"));

    // @ts-expect-error policy.hard_deny merges by union_deny, so it cannot be unset
    const unsetDeny: SettingsPatchForProject = { "policy.hard_deny": null };
    expect<unknown>(unsetDeny).toStrictEqual(rejected("SettingsPatchForProject", "unset-hard-deny"));

    // @ts-expect-error project.configuration has widen gate t3, so the write needs stepUpProof
    const configNoStepUp: SettingsWriteCommand = { ...head, patch: { "project.configuration": "cfg-1" } };
    expect<unknown>(configNoStepUp).toStrictEqual(
      rejected("SettingsWriteCommand", "project-configuration-without-step-up"),
    );
    expect(validateSettingsWriteCommand(configNoStepUp)).toBe(false);
    expect(
      validateSettingsWriteCommand({ ...head, patch: { "project.configuration": "cfg-1" }, stepUpProof: "stepup-1" }),
    ).toBe(true);
  });

  // Why: adding operational project selection and bounding user-only privileged switches must keep
  // PolicyKey unchanged (including policy.widen.{ruleId}) so policyHash projection and policy
  // compilation do not drift.
  it("PolicyKey keeps the exact policy projection including policy.widen.{ruleId}", () => {
    const exact: AssertExact<PolicyKey, ExpectedPolicyKey> = true;
    if (exact !== true) expect.unreachable();

    const allKeys = Object.keys(settingsKeyMeta).filter((k): k is SettingsKey => Object.hasOwn(settingsKeyMeta, k));
    const projected = allKeys.filter((k) => !settingsKeyMeta[k].machineSettable);
    expect<unknown>(projected).toStrictEqual(EXPECTED_POLICY_KEYS);
  });

  // Why: resolvers need shipped fixed defaults, open-map member defaults and external default sources
  // as typed runtime data so no consumer reads keys.yaml or copies catalogue defaults.
  it("the emitter exposes typed fixed defaults, member defaults and default source selectors", () => {
    const partitionExact: AssertExact<SettingsKey, FixedDefaultSettingsKey | SourcedSettingsKey | TemplateSettingsKey> =
      true;
    const fixedDisjointSourced: AssertExact<Extract<FixedDefaultSettingsKey, SourcedSettingsKey>, never> = true;
    const fixedDisjointTemplate: AssertExact<Extract<FixedDefaultSettingsKey, TemplateSettingsKey>, never> = true;
    const memberSubsetTemplate: AssertExact<Exclude<MemberDefaultSettingsKey, TemplateSettingsKey>, never> = true;
    const memberDisjointSourced: AssertExact<Extract<MemberDefaultSettingsKey, SourcedSettingsKey>, never> = true;
    expect([
      partitionExact,
      fixedDisjointSourced,
      fixedDisjointTemplate,
      memberSubsetTemplate,
      memberDisjointSourced,
    ]).toStrictEqual([true, true, true, true, true]);

    if (settingsDefaults["project.configuration"] !== "empty") expect.unreachable();
    if (settingsDefaults["machine.parallelism.provider.claude"] !== 6) expect.unreachable();
    if (settingsDefaults["machine.parallelism.provider.codex"] !== 4) expect.unreachable();
    if (settingsDefaults["machine.parallelism.provider.agy"] !== 4) expect.unreachable();
    if (settingsDefaults["auth.allow_token_in_sandbox.claude"] !== false) expect.unreachable();
    if (settingsDefaults["decide.hosted.enabled"] !== false) expect.unreachable();
    if (settingsDefaults["policy.preset"] !== "supervised") expect.unreachable();
    expect(settingsDefaults["spend.hard_cap"]).toStrictEqual({ variant: "off" });
    expect(settingsApplyPoint("project.skills.follow", settingsDefaults)).toBe("next_stage");

    const defaultsFixture: unknown = JSON.parse(
      readFileSync(join(PACKAGE, "fixtures/valid/settings/SettingsValues/defaults.json"), "utf8"),
    );
    if (!(isRecord(defaultsFixture) && isRecord(defaultsFixture.value))) expect.unreachable();
    for (const [key, value] of Object.entries(settingsDefaults)) {
      expect<unknown>(value, key).toStrictEqual(defaultsFixture.value[key]);
    }

    const chainDefault: SettingsMemberValue<"decide.chains.{kind}"> = settingsMemberDefaults["decide.chains.{kind}"];
    expect(chainDefault).toStrictEqual(["local"]);
    expect(settingsMemberDefaults).toStrictEqual({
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
    expect<unknown>(settingsDefaultSources).toStrictEqual(expectedSources);
    const isSourced = (k: SettingsKey): k is SourcedSettingsKey => Object.hasOwn(settingsDefaultSources, k);
    for (const key of Object.keys(settingsKeyMeta).filter((k): k is SettingsKey => Object.hasOwn(settingsKeyMeta, k))) {
      const meta: SettingsKeyMeta = settingsKeyMeta[key];
      expect(meta.defaultSource, key).toBe(isSourced(key) ? settingsDefaultSources[key] : undefined);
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
    expect(validateSettingsValues(assembled)).toBe(true);
  });

  // Why: canonical snapshot and policy digests sort declared sets while keeping chains and ordered
  // lists intact, so runtime metadata must distinguish every set-valued path from ordered arrays.
  it("the emitter exposes every set-valued path while excluding ordered lists and chains", () => {
    const exactSetKeys: AssertExact<SetSettingsKey, ExpectedSetSettingsKey> = true;
    if (exactSetKeys !== true) expect.unreachable();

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
    expect<unknown>(settingsSetPaths).toStrictEqual(expectedPaths);
  });

  // Why: consumers outside contracts need the derived schema itself without loading a validator.
  it("the snapshot apply point is published as schema data", () => {
    const schema: unknown = JSON.parse(
      readFileSync(join(PACKAGE, "generated/schemas/settings/SettingsApplyPoint.schema.json"), "utf8"),
    );
    if (!isRecord(schema)) expect.unreachable();
    if (schema.$id !== "urn:factory:settings:SettingsApplyPoint:1") expect.unreachable();
    if (!(Array.isArray(schema.enum) && schema.enum.length > 0)) expect.unreachable();
  });

  // Why: resolvers spread or read exported defaults; if nested arrays or objects were mutable, one
  // consumer mutating a resolved value would corrupt the catalogue defaults for every other consumer.
  it("exported defaults and member defaults are deeply frozen", () => {
    expect(Object.isFrozen(settingsDefaults)).toBe(true);
    expect(Object.isFrozen(settingsDefaults["policy.protected_paths"])).toBe(true);
    expect(Object.isFrozen(settingsDefaults["user.release.canary_scope"])).toBe(true);
    expect(Object.isFrozen(settingsDefaults["user.release.canary_scope"].work_types)).toBe(true);
    expect(Object.isFrozen(settingsMemberDefaults)).toBe(true);
    expect(Object.isFrozen(settingsMemberDefaults["decide.chains.{kind}"])).toBe(true);

    const values = { ...settingsDefaults };
    const before = [...settingsDefaults["policy.protected_paths"]];
    expect(() => values["policy.protected_paths"].splice(0)).toThrow(TypeError);
    expect(settingsDefaults["policy.protected_paths"]).toStrictEqual(before);

    const memberBefore = [...settingsMemberDefaults["decide.chains.{kind}"]];
    expect(() => settingsMemberDefaults["decide.chains.{kind}"].push("hosted")).toThrow(TypeError);
    expect(settingsMemberDefaults["decide.chains.{kind}"]).toStrictEqual(memberBefore);
  });

  // Why: structural typing skips excess-property checks on variables; optional never properties ensure
  // forbidden layer keys and proof-gated keys without proofs are still type errors through variables.
  it("patch and command types reject forbidden keys and missing proofs through variables", () => {
    const commandId: unknown = "cmd-var-1";
    if (!validateCommandId(commandId)) expect.unreachable();
    const head = { commandId, layer: "project", scopeId: "p-1", expectedRevision: 1 } as const;

    const machineWithHosted = { "machine.parallelism.max_sessions": 5, "decide.hosted.enabled": true };
    // @ts-expect-error decide.hosted.enabled is forbidden at machine even through an intermediate variable
    const forbiddenViaVar: SettingsPatchForMachine = machineWithHosted;
    expect(validateSettingsPatchForMachine(forbiddenViaVar)).toBe(false);

    const projectWithConfig = { "spend.warn_thresholds": [0.5, 1, 2], "project.configuration": "cfg-1" };
    // @ts-expect-error project.configuration needs stepUpProof even through an intermediate variable
    const missingStepUpViaVar: SettingsWriteCommand = { ...head, patch: projectWithConfig };
    expect(validateSettingsWriteCommand(missingStepUpViaVar)).toBe(false);

    const projectWithCitation = {
      "spend.warn_thresholds": [0.5, 1, 2],
      "project.ship_gate.policy": "two_way_auto" as const,
    };
    // @ts-expect-error project.ship_gate.policy needs privilegedGrantRef even through an intermediate variable
    const missingGrantViaVar: SettingsWriteCommand = { ...head, patch: projectWithCitation, stepUpProof: "stepup-1" };
    expect(validateSettingsWriteCommand(missingGrantViaVar)).toBe(false);
  });

  // Why: every consumer reads strictness here; a guess where two values have no order, or a rounded duration, would let
  // a wider value pass as the stricter one.
  it("compareSettings orders what is ordered and says why when no value satisfies both", () => {
    const at = (key: Parameters<typeof compareSettings>[0], from: unknown, to: unknown) =>
      compareSettings(key, from, to);
    expect(at("ci.tainted_mode", "after_approval", "restricted_runner")).toStrictEqual({
      relation: "incomparable",
      meet: "deny",
    });
    expect(at("policy.research.mode", "code_only", "web_only")).toStrictEqual({
      relation: "incomparable",
      conflict: "no_common_value",
    });
    expect(at("project.boundary", ["a", "b"], ["b", "c"])).toStrictEqual({ relation: "mixed", meet: ["b"] });
    expect(at("policy.approval.action_ttl", { t2: "1h", t3: "1m" }, { t2: "60m", t3: "2m" })).toStrictEqual({
      relation: "looser",
      meet: { t2: "60m", t3: "1m" },
    });
    expect(compareDurations("9007199254740993ms", "9007199254740992ms")).toStrictEqual({
      relation: "tighter",
      meet: "9007199254740992ms",
    });
    expect(compareDurations("2mo", "1mo")).toStrictEqual({ relation: "tighter", meet: "1mo" });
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
      expect(at(key, from, to), `${key} ${JSON.stringify(to)}`).toStrictEqual({ relation: "incomparable", conflict });
  });
});
