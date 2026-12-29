import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type PolicyWidenDelta,
  type SettingsKey,
  type SettingsKeyMeta,
  type SettingsPatchForProject,
  type SettingsPatchForUser,
  settingsDefaults,
  settingsKeyMeta,
  validateSettingsPatchForMachine,
  validateSettingsPatchForProject,
  validateSettingsPatchForUser,
  validateSettingsProvenance,
  validateSettingsValues,
} from "@acharapakha/factory-contracts";
import {
  applyLayerPatch,
  diff,
  explain,
  type HostDefaultsInput,
  type ResolutionInputs,
  type Resolved,
  resolve,
  resolveQuestionChange,
  settingsApplyTransition,
} from "../src/index.ts";
import { COMMON_DEFAULTS, CORE_ROLES, HOST_DEFAULTS, PRESETS, SAMPLE_WORK_TYPE } from "./fixtures.ts";

const BASE: ResolutionInputs = {
  host: HOST_DEFAULTS,
  pack: { common: COMMON_DEFAULTS, presets: PRESETS, roles: CORE_ROLES, workTypes: [SAMPLE_WORK_TYPE] },
};
const withLayers = (layers: ResolutionInputs["layers"]): ResolutionInputs => ({
  ...BASE,
  ...(layers ? { layers } : {}),
});
const project = (values: SettingsPatchForProject): ResolutionInputs["layers"] => ({ project: { revision: 2, values } });
const withPack = (
  pack: Partial<ResolutionInputs["pack"]>,
  layers: ResolutionInputs["layers"] = {},
): ResolutionInputs => ({
  ...BASE,
  pack: { ...BASE.pack, ...pack },
  layers,
});
const withHost = (h: Partial<HostDefaultsInput>): ResolutionInputs => ({ ...BASE, host: { ...HOST_DEFAULTS, ...h } });

function mustResolve(inputs: ResolutionInputs): Resolved {
  const res = resolve(inputs);
  assert.ok(res.ok, JSON.stringify(!res.ok ? res.error : null));
  assert.equal(validateSettingsValues(res.value.values), true);
  assert.equal(validateSettingsProvenance(res.value.provenance), true);
  return res.value;
}
function mustFail(name: string, inputs: ResolutionInputs, code: string): void {
  const res = resolve(inputs);
  assert.equal(res.ok, false, name);
  if (!res.ok)
    assert.ok(
      res.error.some((e) => e.code === code),
      name,
    );
}

// Why: catalogue fixed defaults, member defaults, sourced defaults and the five merge laws (including layer-1 non-operand and item-then-run session precedence) must produce schema-valid values and provenance.
test("resolves defaults, sourced inputs and all five merge rules across eight layers", () => {
  const base = mustResolve(BASE);
  assert.deepEqual(
    [
      base.values["project.configuration"],
      base.values["project.boundary"],
      base.values["project.work_types.{id}.pack_version"],
      base.values["work_type.{id}.loop_caps.{edge}"],
      base.values["machine.providers.agy"],
    ],
    ["empty", [], { ticket: "latest-promoted" }, { "ticket.val_fix": 3 }, { adapter: "disabled", image: "disabled" }],
  );
  const [lead, impl] = [CORE_ROLES[0], SAMPLE_WORK_TYPE.stageBindings[0]];
  assert.ok(lead && impl);
  const profiles = {
    c1: { provider: "claude" as const, model: "c1", effort: "high", modelClass: "coding" as const },
    x1: { provider: "codex" as const, model: "x1", effort: "high", modelClass: "coding" as const },
  };
  const merged = mustResolve({
    ...BASE,
    pack: {
      ...BASE.pack,
      activeWorkType: SAMPLE_WORK_TYPE,
      activeRole: lead,
      activeStage: impl,
      decisionThresholds: { triage: 0.7 },
    },
    layers: {
      machine: { revision: 2, values: { "machine.parallelism.max_sessions": 20, "poc.time_box": "12h" } },
      user: { revision: 3, values: { "policy.cache_max_age": "60s", "user.model_profiles.{id}": profiles } },
      project: {
        revision: 4,
        values: {
          "leases.max_wait_hold": "8h",
          "decide.thresholds.{kind}": { triage: 0.9 },
          "policy.hard_deny": [...COMMON_DEFAULTS.hardDenyFloor, "tool:propose_git_push", "skill:clarify"],
          "project.bindings.{role}": { lead: { chain: ["c1", "x1"] } },
          "session.tools": ["usage_get"],
        },
      },
      stage: { revision: 5, values: { "leases.max_wait_hold": "2h" } },
      session: {
        item: { revision: 6, values: { "poc.time_box": "6h" } },
        run: {
          revision: 7,
          values: { "poc.time_box": "3h", "policy.hard_deny": [...COMMON_DEFAULTS.hardDenyFloor, "extra_deny"] },
        },
      },
    },
  });
  assert.deepEqual(
    [
      merged.values["machine.parallelism.max_sessions"],
      merged.values["policy.cache_max_age"],
      merged.values["leases.max_wait_hold"],
      merged.provenance["leases.max_wait_hold"].layer,
      merged.values["decide.thresholds.{kind}"].triage,
      merged.values["poc.time_box"],
    ],
    [20, "60s", "2h", "stage", 0.9, "3h"],
  );
  const box = explain(merged, { key: "poc.time_box" });
  assert.deepEqual(
    box.contributors.map((c) => [c.origin ?? c.layer, c.value]),
    [
      ["defaults", "24h"],
      ["machine", "12h"],
      ["session_item", "6h"],
      ["session_run", "3h"],
    ],
  );
  assert.equal(box.overridden.length, 3);
  assert.deepEqual(merged.values["session.skills"], ["evidence-discipline", "implement", "least-change", "tdd"]);
  assert.deepEqual(merged.values["session.tools"], [
    "check_in",
    "pipeline_read",
    "pipeline_send",
    "record_evidence",
    "usage_get",
  ]);
  assert.ok(merged.values["policy.hard_deny"].includes("extra_deny"));
});

// Why: half-disabled host providers, disabled promoted descriptors, month-vs-fixed duration conflicts, spend currency/unit conflicts and looser ordered overrides above project must fail closed.
test("rejects malformed host providers, duration and spend unit conflicts, and looser overrides above project", () => {
  const money = (amount: string, currency: string) => ({ variant: "money" as const, limit: { amount, currency } });
  const half = { ...HOST_DEFAULTS.providers, agy: { adapter: "disabled", image: "img:1" } };
  for (const [name, input, code] of [
    ["half-disabled", withHost({ providers: half }), "invalid_host_provider"],
    [
      "disabled promoted",
      withHost({ promotedProviders: { claude: [{ adapter: "disabled", image: "disabled" }] } }),
      "invalid_host_provider",
    ],
    [
      "unpromoted active",
      withHost({ promotedProviders: { claude: [{ adapter: "claude", image: "other:2" }] } }),
      "invalid_host_provider",
    ],
    [
      "month vs days",
      withLayers({
        user: { revision: 1, values: { "leases.max_wait_hold": "1mo" } },
        project: { revision: 2, values: { "leases.max_wait_hold": "30d" } },
      }),
      "duration_conflict",
    ],
    [
      "USD vs EUR",
      withLayers({
        user: { revision: 1, values: { "spend.hard_cap": money("10.00", "USD") } },
        project: { revision: 2, values: { "spend.hard_cap": money("8.00", "EUR") } },
      }),
      "unit_conflict",
    ],
    [
      "money vs tokens",
      withLayers({
        user: { revision: 1, values: { "spend.hard_cap": money("10.00", "USD") } },
        project: { revision: 2, values: { "spend.hard_cap": { variant: "tokens", limit: 5000 } } },
      }),
      "unit_conflict",
    ],
    [
      "negative spend",
      withLayers({ project: { revision: 1, values: { "spend.hard_cap": money("-1.00", "USD") } } }),
      "unit_conflict",
    ],
    [
      "month vs hours above project",
      withLayers({
        project: { revision: 1, values: { "leases.max_wait_hold": "1mo" } },
        stage: { revision: 1, values: { "leases.max_wait_hold": "1h" } },
      }),
      "duration_conflict",
    ],
    [
      "loosened above project",
      withLayers({ stage: { revision: 1, values: { "leases.max_wait_hold": "5h" } } }),
      "loosened_above_project",
    ],
  ] as const) {
    mustFail(name, input, code);
  }
  const exact = mustResolve(
    withLayers({
      user: {
        revision: 1,
        values: {
          "leases.max_wait_hold": "9007199254740993ms",
          "spend.hard_cap": { variant: "off" },
          "retention.transcripts": "6mo",
        },
      },
      project: {
        revision: 2,
        values: { "leases.max_wait_hold": "9007199254740992ms", "spend.hard_cap": money("9007199254740992.05", "USD") },
      },
    }),
  );
  assert.deepEqual(
    [exact.values["leases.max_wait_hold"], exact.values["spend.hard_cap"]],
    ["9007199254740992ms", money("9007199254740992.05", "USD")],
  );
});

// Why: patches must allow unsetting scalar overrides and single template members while forbidding union_deny unsets or dropped denials.
test("applyLayerPatch unsets scalars and single map members and rejects dropped denials", () => {
  const prior = {
    "poc.time_box": "12h" as const,
    "project.bindings.{role}": { lead: { chain: ["p1"] }, validator: { chain: ["p2"] } },
    "policy.hard_deny": [...COMMON_DEFAULTS.hardDenyFloor, "custom_deny"],
  };
  const patched = applyLayerPatch("project", prior, {
    "poc.time_box": null,
    "project.bindings.{role}": { validator: null },
  });
  assert.ok(patched.ok);
  assert.equal(Object.hasOwn(patched.value, "poc.time_box"), false);
  assert.deepEqual(patched.value["project.bindings.{role}"], { lead: { chain: ["p1"] } });
  const dropped = applyLayerPatch("project", prior, { "policy.hard_deny": [...COMMON_DEFAULTS.hardDenyFloor] });
  assert.equal(dropped.ok, false);
  if (!dropped.ok) assert.equal(dropped.error[0]?.code, "deny_entry_dropped");
});

// Why: presets expand policyValues and workSettingValues separately, standard cannot smuggle two_way_auto without its own delta, deltas must be unique and strictly wider, and user ceilings still bound widened projects.
test("enforces preset separation, standard smuggling refusal, widen delta invariants and user ceilings", () => {
  const resPre = mustResolve(withLayers({ project: { revision: 1, values: { "policy.preset": "restricted" } } }));
  assert.deepEqual(
    [
      resPre.values["policy.research.mode"],
      resPre.values["project.attach.interactive_allowed"],
      resPre.values["project.intake.untrusted_comments"],
      resPre.provenance["policy.research.mode"].presetOrigin,
    ],
    ["code_only", false, "ignore", "restricted"],
  );
  assert.ok(resPre.values["policy.hard_deny"].includes("decide:hosted"));

  const preD: PolicyWidenDelta = {
    widen: true,
    targetKey: "policy.preset",
    fromBaseline: "supervised",
    toValue: "standard",
    reason: "r",
    citationRef: "c1",
  };
  mustFail(
    "standard smuggling",
    withLayers({ project: { revision: 1, values: { "policy.widen.{ruleId}": { preset: preD } } } }),
    "loosened_without_widen",
  );

  const shipD: PolicyWidenDelta = {
    widen: true,
    targetKey: "project.ship_gate.policy",
    fromBaseline: "always_ask",
    toValue: "two_way_auto",
    reason: "r",
    citationRef: "c1",
    expiresAt: "2026-12-31T00:00:00.000Z",
  };
  const bytesD: PolicyWidenDelta = {
    widen: true,
    targetKey: "research.release.max_bytes",
    fromBaseline: 2000,
    toValue: 8000,
    reason: "r",
    citationRef: "c1",
  };
  const widened = mustResolve(
    withLayers({
      user: { revision: 2, values: { "research.release.max_bytes": 4000 } },
      project: {
        revision: 3,
        grants: { "project.ship_gate.policy": "grant-ship" },
        values: { "policy.widen.{ruleId}": { p: preD, s: shipD, b: bytesD } },
      },
    }),
  );
  assert.deepEqual(
    [
      widened.values["policy.preset"],
      widened.values["project.ship_gate.policy"],
      widened.values["research.release.max_bytes"],
      widened.provenance["research.release.max_bytes"].layer,
    ],
    ["standard", "two_way_auto", 4000, "user"],
  );
  const shipExp = explain(widened, { key: "project.ship_gate.policy" });
  assert.deepEqual(
    [shipExp.provenance?.grantRef, shipExp.expiresAt, shipExp.notes],
    ["grant-ship", "2026-12-31T00:00:00.000Z", ["auto_ship_unavailable"]],
  );

  const swapD: PolicyWidenDelta = {
    widen: true,
    targetKey: "project.trust.sources",
    fromBaseline: ["owner_auth_channel"],
    toValue: ["other"],
    reason: "r",
    citationRef: "c1",
  };
  for (const [name, values, code] of [
    [
      "duplicate target",
      { "policy.widen.{ruleId}": { a: bytesD, b: { ...bytesD, toValue: 9000 } } },
      "duplicate_widen_target",
    ],
    [
      "baseline mismatch",
      { "policy.widen.{ruleId}": { a: { ...bytesD, fromBaseline: 1000 } } },
      "widen_baseline_mismatch",
    ],
    ["non-wider delta", { "policy.widen.{ruleId}": { a: swapD } }, "widen_not_strictly_wider"],
    [
      "conflicting direct",
      { "research.release.max_bytes": 1500, "policy.widen.{ruleId}": { a: bytesD } },
      "conflicting_direct_edit",
    ],
  ] as const) {
    mustFail(name, withLayers({ project: { revision: 1, values } }), code);
  }
});

// Why: diff must classify tighten, loosen, mixed and conditional apply points accurately while ignoring set permutation and detecting chain reordering.
test("diff classifies tighten, loosen, mixed set/composite changes and conditional apply points", () => {
  const origD = (toValue: string[]): PolicyWidenDelta => ({
    widen: true,
    targetKey: "research.trusted_origins",
    fromBaseline: [],
    toValue,
    reason: "r",
    citationRef: "c1",
  });
  const profs = {
    p1: { provider: "claude" as const, model: "m1", effort: "high", modelClass: "coding" as const },
    p2: { provider: "codex" as const, model: "m2", effort: "high", modelClass: "coding" as const },
  };
  const snap = (revision: number, values: NonNullable<NonNullable<ResolutionInputs["layers"]>["project"]>["values"]) =>
    mustResolve(
      withLayers({
        user: { revision: 1, values: { "user.model_profiles.{id}": profs } },
        project: { revision, values },
      }),
    );

  const before = snap(1, {
    "runtime.resolve_at": "stage",
    "project.skills.follow": "promoted",
    "project.parallelism.max_sessions": 8,
    "policy.approval.action_ttl": { t2: "30m", t3: "15m" },
    "project.channel.steer_from_roles": ["owner", "validator"],
    "project.bindings.{role}": { lead: { chain: ["p1", "p2"] } },
    "policy.widen.{ruleId}": { o: origD(["https://a.example", "https://b.example"]) },
  });
  const after = snap(2, {
    "runtime.resolve_at": "session",
    "project.skills.follow": "pinned",
    "project.parallelism.max_sessions": 4,
    "policy.approval.action_ttl": { t2: "10m", t3: "25m" },
    "project.channel.steer_from_roles": ["validator", "owner"],
    "project.bindings.{role}": { lead: { chain: ["p2", "p1"] } },
    "policy.widen.{ruleId}": { o: origD(["https://b.example", "https://c.example"]) },
  });

  const byKey = new Map(
    diff(before, after).map((c) => [
      "member" in c.path ? `${c.path.key}:${c.path.member}` : c.path.key,
      [c.direction, c.applyPoints],
    ]),
  );
  assert.equal(byKey.has("project.channel.steer_from_roles"), false);
  assert.deepEqual(byKey.get("project.skills.follow"), ["unordered", ["next_session"]]);
  assert.deepEqual(byKey.get("project.parallelism.max_sessions"), ["tighten", ["next_dispatch"]]);
  assert.deepEqual(byKey.get("policy.approval.action_ttl"), ["mixed", ["next_tool_call", "next_session"]]);
  assert.deepEqual(byKey.get("research.trusted_origins"), ["mixed", ["next_tool_call", "next_egress", "next_session"]]);
  assert.deepEqual(byKey.get("project.bindings.{role}:lead"), ["unordered", ["next_session"]]);
});

const canary = { work_types: ["poc"], share: 0.1, soak_runs: 9, reversible_only: true };
const promote = { exposed_items: 9, max_failures: 0, required_capabilities_exercised: true };
const TTL = { t2: "10m", t3: "10m" };
const tokens = (limit: number) => ({ variant: "tokens", limit });
const money = (amount: string) => ({ variant: "money", limit: { amount, currency: "USD" } });
/** Every ordered key with a stricter and a looser value; one row per neighbouring pair of values or per part. */
const ORDER: readonly (readonly [SettingsKey, unknown, unknown])[] = [
  ["project.release.allow_canary", false, true],
  ["user.release.canary_scope", canary, { ...canary, work_types: ["poc", "x"] }],
  ["user.release.canary_scope", canary, { ...canary, share: 0.2 }],
  ["user.release.canary_scope", canary, { ...canary, soak_runs: 8 }],
  ["user.release.canary_scope", canary, { ...canary, reversible_only: false }],
  ["user.release.promote_after", promote, { ...promote, exposed_items: 8 }],
  ["user.release.promote_after", promote, { ...promote, max_failures: 1 }],
  ["user.release.promote_after", promote, { ...promote, required_capabilities_exercised: false }],
  ["user.release.rollback_on", { same_signature_occurrences: 1 }, { same_signature_occurrences: 2 }],
  ["user.release.max_live_builds", 1, 2],
  ["machine.parallelism.max_sessions", 1, 2],
  ["machine.parallelism.provider.claude", 1, 2],
  ["machine.parallelism.provider.codex", 1, 2],
  ["machine.parallelism.provider.agy", 1, 2],
  ["machine.concurrency.communicator_reserve", 1, 2],
  ["user.parallelism.global_max", 1, 2],
  ["project.parallelism.max_sessions", 1, 2],
  ["project.parallelism.per_item", 1, 2],
  ["leases.max_wait_hold", "59m", "1h"],
  ["project.intake.untrusted_comments", "ignore", "quote_as_data"],
  ["run.idle_sandbox_ttl", "59s", "1m"],
  ["run.max_recoveries", 1, 2],
  ["channel.spawn_on_ask", [], ["researcher"]],
  ["project.channel.steer_from_roles", ["owner"], ["owner", "validator"]],
  ["user.attach.default_mode", "read_only", "interactive"],
  ["project.attach.interactive_allowed", false, true],
  ["user.communication.steer_confirm", "always", "if_ambiguous"],
  ["spend.hard_cap", tokens(9), tokens(10)],
  ["spend.hard_cap", money("9.5"), money("10")],
  ["spend.hard_cap", money("10"), { variant: "off" }],
  ["policy.preset", "observe", "restricted"],
  ["policy.preset", "restricted", "supervised"],
  ["policy.preset", "supervised", "standard"],
  ["policy.approval.action_ttl", TTL, { ...TTL, t2: "11m" }],
  ["policy.approval.action_ttl", TTL, { ...TTL, t3: "11m" }],
  ["policy.cache_max_age", "9s", "10s"],
  ["policy.approval.t2_quorum_allowed", false, true],
  ["approvals.approver", "owner", "delegated_role"],
  ["approvals.structured_facts_model", "off", "local"],
  ["project.ship_gate.policy", "always_ask", "two_way_auto"],
  ["project.boundary", [], ["sys"]],
  ["project.trust.sources", ["owner_auth_channel"], ["other", "owner_auth_channel"]],
  ["taint.pinned_dependencies", "untrusted", "trusted"],
  ["ci.tainted_mode", "deny", "after_approval"],
  ["ci.tainted_mode", "deny", "restricted_runner"],
  ["project.ci.runners", [], ["runner"]],
  ["research.sensitive_web", "deny", "release"],
  ["research.sensitive_web", "deny", "trusted_origins"],
  ["research.sensitive_web", "deny", "deterministic_release"],
  ["research.release.max_bytes", 1, 2],
  ["research.trusted_origins", [], ["https://a.example"]],
  ["policy.research.mode", "code_only", "code_first"],
  ["policy.research.mode", "web_only", "code_first"],
  ["project.knowledge.shared_scopes", [], ["scope"]],
  ["evidence.journal.max_bytes", 1, 2],
  ["reconcile.interval", "1m", "2m"],
  ["recovery.boot_deadline", "1m", "2m"],
  ["outbox.stale_after", "1m", "2m"],
  ["observability.capture_content", false, true],
  ["observability.trace_retention", "1d", "2d"],
  ["usage.quota.stale_after", "1m", "2m"],
  ["decide.thresholds.{kind}", { triage: 0.9 }, { triage: 0.8 }],
  ["decide.ship_gate.quorum_voters", 3, 2],
];
const edited = (r: Resolved, key: string, value: unknown): Resolved => ({
  ...r,
  values: { ...r.values, [key]: value },
});

// Why: reading one key's order backwards would let the wider of two layers win or report a loosening as a tightening, so every ordered key is checked both ways.
test("every ordered key resolves to the stricter layer and diffs in the right direction", () => {
  const single = new Set(["channel.delivery", "secrets.on_detect"]); // one value, so nothing to order
  const ordered = Object.entries<SettingsKeyMeta>(settingsKeyMeta).filter(
    ([k, m]) => (m.merge === "min" || m.merge === "restrict") && !single.has(k),
  );
  assert.deepEqual([...new Set(ORDER.map(([k]) => k))].sort(), ordered.map(([k]) => k).sort());

  const base = mustResolve(BASE);
  for (const [key, strict, loose] of ORDER) {
    const what = `${key} ${JSON.stringify(strict)} ${JSON.stringify(loose)}`;
    const [s, l] = [edited(base, key, strict), edited(base, key, loose)];
    const { apply } = settingsKeyMeta[key];
    assert.ok("tighten" in apply, what);
    const seen = (from: Resolved, to: Resolved) => diff(from, to).map((c) => [c.path.key, c.direction, c.applyPoints]);
    assert.deepEqual(seen(l, s), [[key, "tighten", apply.tighten]], what);
    assert.deepEqual(seen(s, l), [[key, "loosen", "loosen" in apply ? apply.loosen : apply.tighten]], what);

    const accepts = [
      ["machine", validateSettingsPatchForMachine],
      ["user", validateSettingsPatchForUser],
      ["project", validateSettingsPatchForProject],
    ] as const;
    const [upper, lower] = accepts.filter(([, ok]) => ok({ [key]: strict })).reverse();
    if (!upper || !lower) continue; // one layer may set it, so only the diff compares two values
    const layers = {
      [lower[0]]: { revision: 1, values: { [key]: loose } },
      [upper[0]]: { revision: 2, values: { [key]: strict } },
    };
    assert.deepEqual(mustResolve(withLayers(layers)).values[key], strict, what);
  }
});

// Why: two modes that each restrict in their own way have no stricter one; picking either would drop the other's restriction.
test("independent restrictions meet at the mode that keeps both, or fail", () => {
  const user = (values: SettingsPatchForUser, over: SettingsPatchForProject = {}) =>
    withLayers({ user: { revision: 1, values }, project: { revision: 2, values: over } });
  const both = mustResolve(
    user({
      "ci.tainted_mode": "restricted_runner",
      "research.sensitive_web": "trusted_origins",
      "policy.research.mode": "web_only",
    }),
  );
  assert.deepEqual(
    [both.values["ci.tainted_mode"], both.values["research.sensitive_web"], both.values["policy.research.mode"]],
    ["deny", "deny", "web_only"],
  );
  mustFail(
    "code-only and web-only",
    user({ "policy.research.mode": "web_only" }, { "policy.research.mode": "code_only" }),
    "no_common_value",
  );
  mustFail(
    "unwidened runner",
    withLayers(project({ "ci.tainted_mode": "restricted_runner" })),
    "loosened_without_widen",
  );

  const base = mustResolve(BASE);
  const [change] = diff(base, edited(base, "ci.tainted_mode", "restricted_runner"));
  assert.deepEqual([change?.direction, change?.applyPoints], ["mixed", ["next_tool_call", "next_session"]]);

  const runner: PolicyWidenDelta = {
    widen: true,
    targetKey: "ci.tainted_mode",
    fromBaseline: "after_approval",
    toValue: "restricted_runner",
    reason: "r",
    citationRef: "c1",
  };
  const widened = mustResolve(withLayers(project({ "policy.widen.{ruleId}": { runner } })));
  assert.equal(widened.values["ci.tainted_mode"], "restricted_runner", "an explicit delta may pick the other mode");
});

const PRESET_KEYS = [
  "policy.preset",
  "policy.research.mode",
  "ci.tainted_mode",
  "project.attach.interactive_allowed",
  "project.intake.untrusted_comments",
] as const;
const presetValues = (r: Resolved) => PRESET_KEYS.map((k) => r.values[k]);

// Why: a preset is its restrictions, not its name; whoever picks one, at any layer, must get every value and denial it stands for, and no later choice may loosen them.
test("every layer's preset restricts, whatever its name's rank", () => {
  const restricted = { "policy.preset": "restricted" } as const;
  const strict = ["restricted", "code_only", "deny", false, "ignore"];
  for (const [name, values] of [
    ["user alone", {}],
    ["user under a supervised project", { "policy.preset": "supervised" }],
  ] as const) {
    const r = mustResolve(withLayers({ user: { revision: 7, values: restricted }, project: { revision: 2, values } }));
    assert.deepEqual(presetValues(r), strict, name);
    assert.ok(r.values["policy.hard_deny"].includes("decide:hosted"), name);
    const { layer, revision, presetOrigin } = r.provenance["policy.research.mode"];
    assert.deepEqual([layer, revision, presetOrigin], ["user", 7, "restricted"], name);
  }

  const common = { ...COMMON_DEFAULTS, defaultPolicyPreset: "restricted" as const };
  const observe = mustResolve(withPack({ common }, project({ "policy.preset": "observe" })));
  assert.deepEqual(presetValues(observe), ["observe", ...strict.slice(1)], "observe under a restricted default");
  const wider = {
    "project.attach.interactive_allowed": true,
    "project.intake.untrusted_comments": "quote_as_data",
  } as const;
  const user = mustResolve(withPack({ common }, { user: { revision: 1, values: wider } }));
  assert.deepEqual(presetValues(user), strict, "a user value looser than the default preset");

  const delta: PolicyWidenDelta = {
    widen: true,
    targetKey: "policy.preset",
    fromBaseline: "restricted",
    toValue: "supervised",
    reason: "r",
    citationRef: "c1",
  };
  const widened = mustResolve(withPack({ common }, project({ "policy.widen.{ruleId}": { delta } })));
  assert.deepEqual(
    presetValues(widened),
    ["supervised", "code_first", "after_approval", true, "quote_as_data"],
    "widened",
  );
});

// Why: on a tie the highest layer that took part is the one that decided, so an owner sees that their own setting holds.
test("a user value equal to the shipped one is attributed to the user", () => {
  const r = mustResolve(withLayers({ user: { revision: 7, values: { "project.ship_gate.policy": "always_ask" } } }));
  const { layer, revision } = r.provenance["project.ship_gate.policy"];
  assert.deepEqual([layer, revision], ["user", 7]);
});

const BINDINGS = "project.bindings.{role}";
const profile = (provider: string, modelClass: "coding" | "review" = "coding") => ({
  provider,
  model: "m",
  effort: "high",
  modelClass,
});
const PROFILES = {
  "user.model_profiles.{id}": {
    c1: profile("claude"),
    x1: profile("codex"),
    a1: profile("agy"),
    cr: profile("claude", "review"),
    xr: profile("codex", "review"),
    n1: profile("newcomer"),
  },
};
const OFF = { adapter: "disabled", image: "disabled" };
function bindingError(name: string, inputs: ResolutionInputs): string | undefined {
  const res = resolve(inputs);
  assert.equal(res.ok, false, name);
  const e = res.ok ? undefined : res.error[0];
  return e?.code === "binding_invalid" ? e.error.code : e?.code;
}

// Why: a session may narrow a role but never undo what the layers up to the project decided about its providers, whichever of them decided it.
test("a narrower layer keeps the providers and the distinction of the layers below", () => {
  const user = { revision: 1, values: PROFILES };
  const session = (lead: { chain: string[]; distinct_provider_from?: string }) => ({
    session: { revision: 3, values: { [BINDINGS]: { lead } } },
  });
  const apart = project({
    [BINDINGS]: { lead: { chain: ["c1", "x1"], distinct_provider_from: "validator" }, validator: { chain: ["cr"] } },
  });
  assert.equal(
    bindingError("drops the distinction", withLayers({ user, ...apart, ...session({ chain: ["c1"] }) })),
    "UNSATISFIABLE_DIVERSITY",
  );
  const kept = mustResolve(withLayers({ user, ...apart, ...session({ chain: ["x1"] }) }));
  assert.deepEqual(kept.values[BINDINGS].lead, { chain: ["x1"], distinct_provider_from: "validator" });

  const removed = { user: { revision: 1, values: { ...PROFILES, [BINDINGS]: { lead: { chain: ["c1"] } } } } };
  assert.equal(
    bindingError(
      "brings back what the user removed",
      withPack({ bindings: { lead: { chain: ["c1", "x1"] } } }, { ...removed, ...session({ chain: ["x1"] }) }),
    ),
    "REMOVED_PROVIDER_REINTRODUCED",
  );
  const same = mustResolve(withLayers({ ...removed, ...session({ chain: ["c1"] }) }));
  assert.deepEqual(same.values[BINDINGS].lead, { chain: ["c1"] }, "bound by the user only");

  const roles = CORE_ROLES.map((r) =>
    r.roleId === "validator" ? { ...r, distinctProviderFrom: ["lead" as const] } : r,
  );
  const together = project({ [BINDINGS]: { lead: { chain: ["c1"] }, validator: { chain: ["cr"] } } });
  assert.equal(
    bindingError("distinction of the role definition", withPack({ roles }, { user, ...together })),
    "UNSATISFIABLE_DIVERSITY",
  );
});

type Lead = { chain: string[]; distinct_provider_from?: string };
/** Every place above the project that can bind a role, lowest first. */
const ABOVE = ["work_type default", "work_type", "role", "stage", "session item", "session run", "session"] as const;
function bindAbove(at: Partial<Record<(typeof ABOVE)[number], Lead>>, projectBindings: Record<string, Lead>) {
  const say = (lead: Lead | undefined) => ({ revision: 3, values: lead ? { [BINDINGS]: { lead } } : {} });
  const packed = at["work_type default"];
  return withPack(packed ? { activeWorkType: { ...SAMPLE_WORK_TYPE, settingsDefaults: say(packed).values } } : {}, {
    user: { revision: 1, values: PROFILES },
    ...project({ [BINDINGS]: projectBindings }),
    work_type: say(at.work_type),
    role: say(at.role),
    stage: say(at.stage),
    session: at.session ? say(at.session) : { item: say(at["session item"]), run: say(at["session run"]) },
  });
}

// Why: each layer above the project narrows the one below it; comparing only with the project would let a session undo what a stage or an item restricted.
test("no layer above the project undoes a binding restriction of one below it", () => {
  const validator = { chain: ["cr"] };
  const open = { lead: { chain: ["c1", "x1"] }, validator };
  const apart = { chain: ["c1", "x1"], distinct_provider_from: "validator" };
  for (const [i, low] of ABOVE.entries())
    for (const high of ABOVE.slice(i + 1)) {
      if (high === "session" && low.startsWith("session ")) continue; // a session has one shape or the other
      const what = `${low} then ${high}`;
      const error = (a: Lead, b: Lead) => bindingError(what, bindAbove({ [low]: a, [high]: b }, open));
      assert.equal(error({ chain: ["c1"] }, { chain: ["x1"] }), "REMOVED_PROVIDER_REINTRODUCED", what);
      assert.equal(error(apart, { chain: ["c1"] }), "UNSATISFIABLE_DIVERSITY", what);
      assert.equal(error(apart, { chain: ["x1"], distinct_provider_from: "architect" }), "DISTINCTION_REPLACED", what);
      const kept = mustResolve(bindAbove({ [low]: apart, [high]: { chain: ["x1"] } }, open));
      assert.deepEqual(kept.values[BINDINGS].lead, { ...apart, chain: ["x1"] }, what);
    }
});

// Why: a role nobody bound has no provider the project agreed to; only the active work type's own defaults may bind it first, and later layers then narrow that.
test("above the project only the active work type's defaults bind an unbound role", () => {
  const unbound = { validator: { chain: ["cr"] } };
  const seed = { chain: ["c1", "x1"] };
  for (const layer of ABOVE.slice(1)) {
    assert.equal(bindingError(layer, bindAbove({ [layer]: seed }, unbound)), "REMOVED_PROVIDER_REINTRODUCED", layer);
    const narrowed = mustResolve(bindAbove({ "work_type default": seed, [layer]: { chain: ["x1"] } }, unbound));
    assert.deepEqual(narrowed.values[BINDINGS].lead, { chain: ["x1"] }, layer);
  }
});

// Why: the machine's own layer decides which providers run there; judging the shipped host values instead would bind a role to a disabled provider or start an image nobody promoted.
test("provider checks read the resolved machine values", () => {
  const user = { revision: 1, values: PROFILES };
  const lead = (id: string) => project({ [BINDINGS]: { lead: { chain: [id] } } });
  const machine = (values: Readonly<Record<string, unknown>>) => ({ machine: { revision: 1, values } });
  const need = (layers: ResolutionInputs["layers"]) => ({ ...withLayers(layers), requiredRoles: ["lead"] });
  const { claude } = HOST_DEFAULTS.providers;
  assert.ok(claude);
  const promoted = withHost({ promotedProviders: { claude: [claude] } });

  assert.equal(bindingError("required role unbound", need({ user })), "EMPTY_ACTIVE_BINDING");
  assert.equal(bindingError("host has it disabled", need({ user, ...lead("a1") })), "EMPTY_ACTIVE_BINDING");
  assert.equal(
    bindingError("machine disabled it", need({ user, ...lead("x1"), ...machine({ "machine.providers.codex": OFF }) })),
    "EMPTY_ACTIVE_BINDING",
  );
  const agy = machine({ "machine.providers.agy": { adapter: "agy", image: "agy:1" } });
  assert.deepEqual(mustResolve(need({ user, ...lead("a1"), ...agy })).values[BINDINGS].lead, { chain: ["a1"] });
  // A provider that the settings have no switch for is on.
  assert.deepEqual(mustResolve(need({ user, ...lead("n1") })).values[BINDINGS].lead, { chain: ["n1"] });
  const half = machine({ "machine.providers.codex": { adapter: "disabled", image: "img:1" } });
  mustFail("half-disabled by the machine", withLayers(half), "invalid_host_provider");
  const other = machine({ "machine.providers.claude": { adapter: "claude", image: "other:9" } });
  mustFail("not promoted", { ...promoted, layers: other }, "invalid_host_provider");
});

// Why: only the active work type speaks for a run; a binding taken from another would depend on the order of the list, and a repeated type would silently win.
test("work types that are not active set no binding and may not repeat", () => {
  const typed = (typeId: string, chain: string[]) => ({
    ...SAMPLE_WORK_TYPE,
    definition: { ...SAMPLE_WORK_TYPE.definition, typeId },
    settingsDefaults: { [BINDINGS]: { lead: { chain } } },
  });
  const [a, b] = [typed("aaa", ["c1"]), typed("bbb", ["x1"])];
  const layers = { user: { revision: 1, values: PROFILES } };
  for (const workTypes of [
    [a, b],
    [b, a],
  ])
    assert.deepEqual(mustResolve(withPack({ workTypes }, layers)).values[BINDINGS], {});
  const active = mustResolve(withPack({ workTypes: [a, b], activeWorkType: b }, layers));
  assert.deepEqual(
    [active.values[BINDINGS].lead?.chain, active.provenance[BINDINGS].lead?.layer],
    [["x1"], "work_type"],
  );
  mustFail("repeated type", withPack({ workTypes: [a, a] }), "invalid_input");
});

// Why: the file of a work type sets the pace of each stage; with one pace for all, a stage that needs a closer look would not get it.
test("each stage checks in as its file says unless a value is stored for the stage", () => {
  const [implement, validate, ship] = SAMPLE_WORK_TYPE.stageBindings;
  assert.ok(implement && validate && ship);
  const lines = { everyTurns: 4, everyMinutes: 20, sameFailureRepeats: 2, spendPercent: 50 };
  const triggers = (activeStage: typeof implement, layers?: ResolutionInputs["layers"]) => {
    const { values, provenance } = mustResolve(withPack({ activeStage }, layers));
    return [values["check_in.triggers"], provenance["check_in.triggers"].layer];
  };
  const set = { every_turns: 4, every_minutes: 20, same_failure_repeats: 2, spend_fraction: 0.5 };
  assert.deepEqual(triggers({ ...implement, checkInTriggers: lines }), [set, "stage"]);
  assert.deepEqual(triggers({ ...validate, checkInTriggers: { ...lines, everyTurns: 9 } }), [
    { ...set, every_turns: 9 },
    "stage",
  ]);
  assert.deepEqual(triggers(ship), [settingsDefaults["check_in.triggers"], "defaults"]);

  const stored = { ...set, every_turns: 30 };
  const layers = { stage: { revision: 1, values: { "check_in.triggers": stored } } };
  assert.deepEqual(triggers({ ...implement, checkInTriggers: lines }, layers), [stored, "stage"]);
});

// Why: inputs reach this function from stored rows; a part it does not know must be refused, never skipped, and never thrown on.
test("unknown or damaged inputs are refused", () => {
  const raw = (over: string): ResolutionInputs => ({ ...BASE, ...JSON.parse(over) });
  const floor = { ...COMMON_DEFAULTS, hardDenyFloor: COMMON_DEFAULTS.hardDenyFloor.slice(1) };
  for (const [name, inputs, code] of [
    ["boundary as text", raw('{"projectBoundary":"abc"}'), "invalid_input"],
    ["boundary as a number", raw('{"projectBoundary":5}'), "invalid_input"],
    ["unknown layer", raw('{"layers":{"stages":{"revision":1,"values":{}}}}'), "invalid_input"],
    [
      "session with both shapes",
      raw('{"layers":{"session":{"revision":1,"values":{},"run":{"revision":1,"values":{}}}}}'),
      "invalid_layer",
    ],
    [
      "no host providers",
      { ...BASE, host: { ...HOST_DEFAULTS, providers: JSON.parse("null") } },
      "invalid_host_provider",
    ],
    ["floor entry missing", withPack({ common: floor }), "floor_violation"],
  ] as const)
    mustFail(name, inputs, code);
});

// Why: a denial that disappears between two snapshots is a loosening, though the key can only grow within one layer.
test("diff reports a dropped denial as a loosening", () => {
  const base = mustResolve(BASE);
  const more = mustResolve(withLayers(project({ "policy.hard_deny": ["extra"] })));
  const other = mustResolve(withLayers(project({ "policy.hard_deny": ["other"] })));
  const direction = (from: Resolved, to: Resolved) => diff(from, to).map((c) => c.direction);
  assert.deepEqual(
    [direction(base, more), direction(more, base), direction(more, other)],
    [["tighten"], ["loosen"], ["mixed"]],
  );
});

// Why: whatever the entry exports, other packages may build on; internal helpers and constants must stay free to change.
test("the entry exposes the rules and no helper", async () => {
  assert.deepEqual(Object.keys(await import("../src/index.ts")).sort(), [
    "SETUP_STEPS",
    "applyLayerPatch",
    "applyWorkTypeOverrides",
    "bindingRemovalTransition",
    "diff",
    "enrollmentTransition",
    "explain",
    "openEnrollment",
    "packOverrideTransition",
    "projectTransition",
    "resolve",
    "resolveQuestionChange",
    "settingsApplyTransition",
    "settingsRevisionTransition",
    "validateBindingChains",
    "validateBindingChange",
    "validatePackOverrides",
  ]);
});

test("allowing questions matches setup with the original defaults and the next project revision", () => {
  const deny = "policy.hard_deny";
  const tools = "session.tools";
  const skills = "session.skills";
  const removals = ["skill:tdd", "tool:pipeline_ask"];
  const installed = { ...BASE.pack, common: { ...COMMON_DEFAULTS, commonTools: ["other", "pipeline_ask"] } };
  for (const source of ["project", "user", "neither"]) {
    const user = { revision: 3, values: source === "user" ? { [tools]: ["pipeline_ask"], [skills]: ["tdd"] } : {} };
    const values = {
      [deny]: ["other", ...removals],
      [skills]: source === "project" ? ["tdd", "own"] : ["own"],
      [tools]: source === "project" ? ["pipeline_ask", "usage_get"] : ["usage_get"],
      "decide.thresholds.{kind}": { triage: 0.7 },
    };
    const layers = { user, project: { revision: 4, values } };
    const before = mustResolve(withLayers(layers));
    const project = { revision: 5, values: { ...values, [deny]: ["other"] } };
    const { values: expected, provenance } = mustResolve(withLayers({ user, project }));
    assert.deepEqual(resolveQuestionChange(before, layers, installed, removals), {
      ok: true,
      value: { values: expected, provenance },
    });
  }
});

test("a denial from the stored pack, the user or an installed preset still holds", () => {
  const removals = ["tool:pipeline_ask"];
  const values = { "policy.hard_deny": removals };
  const project = { revision: 2, values: { ...values, "policy.preset": "observe" as const } };
  const layers = { project, user: { revision: 1, values: {} } };
  const before = mustResolve(withLayers(layers));
  const common = { ...COMMON_DEFAULTS, hardDenyFloor: [...COMMON_DEFAULTS.hardDenyFloor, "tool:pipeline_ask"] };
  const fromPack = mustResolve(withPack({ common }));
  assert.equal(resolveQuestionChange(fromPack, layers, BASE.pack, removals).ok, false);
  assert.equal(
    resolveQuestionChange(before, { project, user: { revision: 1, values } }, BASE.pack, removals).ok,
    false,
  );
  for (const id of ["observe", "supervised"]) {
    const presets = PRESETS.map((p) => (p.presetId === id ? { ...p, extraHardDeny: ["tool:pipeline_ask"] } : p));
    assert.equal(resolveQuestionChange(before, layers, { ...BASE.pack, presets }, removals).ok, false);
  }
});

test("a deny removal queues for new tickets and shows the tool it releases", () => {
  const key = "policy.hard_deny";
  const values = { [key]: ["tool:pipeline_ask"], "session.tools": ["pipeline_ask"] };
  const before = mustResolve(withLayers(project(values)));
  const after = mustResolve(withLayers(project({ ...values, [key]: [] })));
  assert.equal(applyLayerPatch("project", values, { [key]: [] }).ok, false);
  for (const [from, to, point, tag] of [
    [before, after, "new_items", "queued"],
    [after, before, "immediate", "applied_live"],
  ] as const) {
    const changes = diff(from, to);
    const deny = changes.find((c) => c.path.key === key);
    assert.ok(deny);
    assert.deepEqual(deny.applyPoints, [point]);
    assert.ok(deny.direction !== "mixed");
    const applied = settingsApplyTransition(
      { tag: "pending", key, point },
      { type: "apply_classified", direction: deny.direction },
    );
    assert.ok(applied.ok);
    assert.equal(applied.value.state.tag, tag);
    assert.deepEqual(changes.find((c) => c.path.key === "session.tools")?.next, to.values["session.tools"]);
  }
});
