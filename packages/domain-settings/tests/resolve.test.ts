import assert from "node:assert/strict";
import { test } from "node:test";
import type { PolicyWidenDelta } from "@acharapakha/factory-contracts";
import { validateSettingsProvenance, validateSettingsValues } from "@acharapakha/factory-contracts";
import {
  applyLayerPatch,
  diff,
  explain,
  type HostDefaultsInput,
  type ResolutionInputs,
  type Resolved,
  resolve,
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
