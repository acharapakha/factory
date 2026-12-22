import assert from "node:assert/strict";
import { test } from "node:test";
import type { PolicyWidenDelta } from "@acharapakha/factory-contracts";
import { validateSettingsProvenance, validateSettingsValues } from "@acharapakha/factory-contracts";
import { applyLayerPatch, diff, explain, type ResolutionInputs, type Resolved, resolve } from "../src/index.ts";
import { COMMON_DEFAULTS, CORE_ROLES, HOST_DEFAULTS, PRESETS, SAMPLE_WORK_TYPE } from "./fixtures.ts";

const BASE: ResolutionInputs = {
  host: HOST_DEFAULTS,
  pack: { common: COMMON_DEFAULTS, presets: PRESETS, roles: CORE_ROLES, workTypes: [SAMPLE_WORK_TYPE] },
};

function mustResolve(inputs: ResolutionInputs): Resolved {
  const res = resolve(inputs);
  assert.ok(res.ok, JSON.stringify(!res.ok ? res.error : null));
  assert.equal(validateSettingsValues(res.value.values), true);
  assert.equal(validateSettingsProvenance(res.value.provenance), true);
  return res.value;
}

// Why: catalogue fixed defaults, member defaults, sourced defaults and the five merge laws (including layer-1 non-operand and item-then-run session precedence) must produce schema-valid values and provenance.
test("resolves defaults, sourced inputs and all five merge rules across eight layers", () => {
  const base = mustResolve(BASE);
  assert.equal(base.values["project.configuration"], "empty");
  assert.deepEqual(base.values["project.boundary"], []);
  assert.deepEqual(base.values["project.work_types.{id}.pack_version"], { ticket: "latest-promoted" });
  assert.deepEqual(base.values["work_type.{id}.loop_caps.{edge}"], { "ticket.val_fix": 3 });
  assert.deepEqual(base.values["machine.providers.agy"], { adapter: "disabled", image: "disabled" });

  const leadRole = CORE_ROLES[0];
  const implStage = SAMPLE_WORK_TYPE.stageBindings[0];
  assert.ok(leadRole !== undefined && implStage !== undefined);
  const merged = mustResolve({
    ...BASE,
    pack: {
      ...BASE.pack,
      activeWorkType: SAMPLE_WORK_TYPE,
      activeRole: leadRole,
      activeStage: implStage,
      decisionThresholds: { triage: 0.7 },
    },
    layers: {
      machine: { revision: 2, values: { "machine.parallelism.max_sessions": 20, "poc.time_box": "12h" } },
      user: {
        revision: 3,
        values: {
          "policy.cache_max_age": "60s",
          "user.model_profiles.{id}": {
            "p-claude": { provider: "claude", model: "c1", effort: "high", modelClass: "coding" },
            "p-codex": { provider: "codex", model: "x1", effort: "high", modelClass: "coding" },
          },
        },
      },
      project: {
        revision: 4,
        values: {
          "leases.max_wait_hold": "8h",
          "decide.thresholds.{kind}": { triage: 0.9 },
          "policy.hard_deny": [...COMMON_DEFAULTS.hardDenyFloor, "tool:propose_git_push", "skill:clarify"],
          "project.bindings.{role}": { lead: { chain: ["p-claude", "p-codex"] } },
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

  // Layer 1 is not an operand of min: machine 20 over default 12 resolves to 20; user 60s over 30s resolves to 60s.
  assert.equal(merged.values["machine.parallelism.max_sessions"], 20);
  assert.equal(merged.values["policy.cache_max_age"], "60s");
  // Project raised leases.max_wait_hold to 8h, then stage tightened it to 2h.
  assert.equal(merged.values["leases.max_wait_hold"], "2h");
  assert.equal(merged.provenance["leases.max_wait_hold"].layer, "stage");
  // Thresholds use restrict where higher is stricter: 0.9 beats 0.7.
  assert.equal(merged.values["decide.thresholds.{kind}"].triage, 0.9);
  // Session item (6h) then run (3h) preserves both origins for explain while run wins override.
  assert.equal(merged.values["poc.time_box"], "3h");
  const boxExplain = explain(merged, { key: "poc.time_box" });
  assert.deepEqual(
    boxExplain.contributors.map((c) => [c.layer, c.origin ?? "layer", c.value]),
    [
      ["defaults", "layer", "24h"],
      ["machine", "layer", "12h"],
      ["session", "session_item", "6h"],
      ["session", "session_run", "3h"],
    ],
  );
  assert.equal(boxExplain.overridden.length, 3);
  // set_union_minus_deny unions common + work_type + role + stage + project and removes denied skill:clarify and tool:propose_git_push.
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

// Why: half-disabled host providers, disabled promoted descriptors, policy keys on machine, month-vs-fixed duration conflicts, spend currency/unit conflicts and looser ordered overrides above project must fail closed.
test("rejects malformed host providers, duration and spend unit conflicts, and looser overrides above project", () => {
  const failures: readonly [string, ResolutionInputs, string][] = [
    [
      "half-disabled adapter",
      {
        ...BASE,
        host: {
          ...HOST_DEFAULTS,
          providers: { ...HOST_DEFAULTS.providers, agy: { adapter: "disabled", image: "img:1" } },
        },
      },
      "invalid_host_provider",
    ],
    [
      "disabled in promoted descriptors",
      {
        ...BASE,
        host: {
          ...HOST_DEFAULTS,
          promotedProviders: { claude: [{ adapter: "disabled", image: "disabled" }] },
        },
      },
      "invalid_host_provider",
    ],
    [
      "unpromoted enabled host provider",
      {
        ...BASE,
        host: {
          ...HOST_DEFAULTS,
          promotedProviders: { claude: [{ adapter: "claude", image: "registry.example/claude:2" }] },
        },
      },
      "invalid_host_provider",
    ],
    [
      "calendar month vs fixed days duration conflict",
      {
        ...BASE,
        layers: {
          user: { revision: 1, values: { "leases.max_wait_hold": "1mo" } },
          project: { revision: 2, values: { "leases.max_wait_hold": "30d" } },
        },
      },
      "duration_conflict",
    ],
    [
      "spend currency conflict USD vs EUR",
      {
        ...BASE,
        layers: {
          user: {
            revision: 1,
            values: { "spend.hard_cap": { variant: "money", limit: { amount: "10.00", currency: "USD" } } },
          },
          project: {
            revision: 2,
            values: { "spend.hard_cap": { variant: "money", limit: { amount: "8.00", currency: "EUR" } } },
          },
        },
      },
      "unit_conflict",
    ],
    [
      "spend unit conflict money vs tokens",
      {
        ...BASE,
        layers: {
          user: {
            revision: 1,
            values: { "spend.hard_cap": { variant: "money", limit: { amount: "10.00", currency: "USD" } } },
          },
          project: { revision: 2, values: { "spend.hard_cap": { variant: "tokens", limit: 5000 } } },
        },
      },
      "unit_conflict",
    ],
    [
      "negative spend amount",
      {
        ...BASE,
        layers: {
          project: {
            revision: 1,
            values: { "spend.hard_cap": { variant: "money", limit: { amount: "-1.00", currency: "USD" } } },
          },
        },
      },
      "unit_conflict",
    ],
    [
      "stage loosens leases.max_wait_hold above project default",
      { ...BASE, layers: { stage: { revision: 1, values: { "leases.max_wait_hold": "5h" } } } },
      "loosened_above_project",
    ],
  ];

  for (const [name, input, code] of failures) {
    const res = resolve(input);
    assert.equal(res.ok, false, name);
    if (!res.ok)
      assert.ok(
        res.error.some((e) => e.code === code),
        `${name}: ${JSON.stringify(res.error)}`,
      );
  }

  // Exact BigInt duration comparison past MAX_SAFE_INTEGER and exact nonnegative decimal money comparison with off unbounded.
  const exact = mustResolve({
    ...BASE,
    layers: {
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
        values: {
          "leases.max_wait_hold": "9007199254740992ms",
          "spend.hard_cap": { variant: "money", limit: { amount: "9007199254740992.05", currency: "USD" } },
        },
      },
    },
  });
  assert.equal(exact.values["leases.max_wait_hold"], "9007199254740992ms");
  assert.deepEqual(exact.values["spend.hard_cap"], {
    variant: "money",
    limit: { amount: "9007199254740992.05", currency: "USD" },
  });
});

// Why: patches must allow unsetting scalar overrides and single template members while forbidding union_deny unsets or dropped denials.
test("applyLayerPatch unsets scalars and single map members and rejects dropped denials", () => {
  const prior = {
    "poc.time_box": "12h" as const,
    "project.bindings.{role}": {
      lead: { chain: ["p1"] },
      validator: { chain: ["p2"] },
    },
    "policy.hard_deny": [...COMMON_DEFAULTS.hardDenyFloor, "custom_deny"],
  };
  const patched = applyLayerPatch("project", prior, {
    "poc.time_box": null,
    "project.bindings.{role}": { validator: null },
  });
  assert.ok(patched.ok);
  assert.equal(Object.hasOwn(patched.value, "poc.time_box"), false);
  assert.deepEqual(patched.value["project.bindings.{role}"], { lead: { chain: ["p1"] } });

  const dropped = applyLayerPatch("project", prior, {
    "policy.hard_deny": [...COMMON_DEFAULTS.hardDenyFloor],
  });
  assert.equal(dropped.ok, false);
  if (!dropped.ok) assert.equal(dropped.error[0]?.code, "deny_entry_dropped");
});

// Why: presets expand policyValues and workSettingValues separately, standard cannot smuggle two_way_auto without its own delta, deltas must be unique and strictly wider, and user ceilings still bound widened projects.
test("enforces preset separation, standard smuggling refusal, widen delta invariants and user ceilings", () => {
  const restricted = mustResolve({
    ...BASE,
    layers: { project: { revision: 1, values: { "policy.preset": "restricted" } } },
  });
  assert.equal(restricted.values["policy.research.mode"], "code_only");
  assert.equal(restricted.values["project.attach.interactive_allowed"], false);
  assert.equal(restricted.values["project.intake.untrusted_comments"], "ignore");
  assert.ok(restricted.values["policy.hard_deny"].includes("decide:hosted"));
  assert.equal(restricted.provenance["policy.research.mode"].presetOrigin, "restricted");

  const presetDelta: PolicyWidenDelta = {
    widen: true,
    targetKey: "policy.preset",
    fromBaseline: "supervised",
    toValue: "standard",
    reason: "trusted",
    citationRef: "cite-1",
  };
  // Smuggling two_way_auto through standard without a project.ship_gate.policy delta is refused.
  const smuggled = resolve({
    ...BASE,
    layers: { project: { revision: 1, values: { "policy.widen.{ruleId}": { preset: presetDelta } } } },
  });
  assert.equal(smuggled.ok, false);
  if (!smuggled.ok) assert.ok(smuggled.error.some((e) => e.code === "loosened_without_widen"));

  const shipDelta: PolicyWidenDelta = {
    widen: true,
    targetKey: "project.ship_gate.policy",
    fromBaseline: "always_ask",
    toValue: "two_way_auto",
    reason: "auto two-way",
    citationRef: "cite-1",
    expiresAt: "2026-12-31T00:00:00.000Z",
  };
  const bytesDelta: PolicyWidenDelta = {
    widen: true,
    targetKey: "research.release.max_bytes",
    fromBaseline: 2000,
    toValue: 8000,
    reason: "larger excerpts",
    citationRef: "cite-1",
  };
  const widenedUnderCeiling = mustResolve({
    ...BASE,
    layers: {
      user: { revision: 2, values: { "research.release.max_bytes": 4000 } },
      project: {
        revision: 3,
        grants: { "project.ship_gate.policy": "grant-ship" },
        values: {
          "policy.widen.{ruleId}": { preset: presetDelta, ship: shipDelta, bytes: bytesDelta },
        },
      },
    },
  });
  assert.equal(widenedUnderCeiling.values["policy.preset"], "standard");
  assert.equal(widenedUnderCeiling.values["project.ship_gate.policy"], "two_way_auto");
  // User ceiling 4000 bounds project widen 8000; user is decisive.
  assert.equal(widenedUnderCeiling.values["research.release.max_bytes"], 4000);
  assert.equal(widenedUnderCeiling.provenance["research.release.max_bytes"].layer, "user");

  const shipExplain = explain(widenedUnderCeiling, { key: "project.ship_gate.policy" });
  assert.equal(shipExplain.provenance?.grantRef, "grant-ship");
  assert.equal(shipExplain.expiresAt, "2026-12-31T00:00:00.000Z");
  assert.deepEqual(shipExplain.notes, ["auto_ship_unavailable"]);

  // Duplicate widen target, mismatched baseline, non-wider delta and conflicting direct edit all fail closed.
  const nonWiderTrustDelta: PolicyWidenDelta = {
    widen: true,
    targetKey: "project.trust.sources",
    fromBaseline: ["owner_auth_channel"],
    toValue: ["other_source"],
    reason: "swap",
    citationRef: "cite-1",
  };
  for (const [name, projectValues, code] of [
    [
      "duplicate widen target",
      { "policy.widen.{ruleId}": { a: bytesDelta, b: { ...bytesDelta, toValue: 9000 } } },
      "duplicate_widen_target",
    ],
    [
      "baseline mismatch",
      { "policy.widen.{ruleId}": { a: { ...bytesDelta, fromBaseline: 1000 } } },
      "widen_baseline_mismatch",
    ],
    ["non-wider set delta", { "policy.widen.{ruleId}": { a: nonWiderTrustDelta } }, "widen_not_strictly_wider"],
    [
      "conflicting direct edit alongside delta",
      { "research.release.max_bytes": 1500, "policy.widen.{ruleId}": { a: bytesDelta } },
      "conflicting_direct_edit",
    ],
  ] as const) {
    const res = resolve({ ...BASE, layers: { project: { revision: 1, values: projectValues } } });
    assert.equal(res.ok, false, name);
    if (!res.ok)
      assert.ok(
        res.error.some((e) => e.code === code),
        name,
      );
  }
});

// Why: diff must classify tighten, loosen, mixed and conditional apply points accurately while ignoring set permutation and detecting chain reordering.
test("diff classifies tighten, loosen, mixed set/composite changes and conditional apply points", () => {
  const originDelta = (toValue: string[]): PolicyWidenDelta => ({
    widen: true,
    targetKey: "research.trusted_origins",
    fromBaseline: [],
    toValue,
    reason: "vetted",
    citationRef: "cite-1",
  });
  const before = mustResolve({
    ...BASE,
    layers: {
      user: {
        revision: 1,
        values: {
          "user.model_profiles.{id}": {
            p1: { provider: "claude", model: "m1", effort: "high", modelClass: "coding" },
            p2: { provider: "codex", model: "m2", effort: "high", modelClass: "coding" },
          },
        },
      },
      project: {
        revision: 1,
        values: {
          "runtime.resolve_at": "stage",
          "project.skills.follow": "promoted",
          "project.parallelism.max_sessions": 8,
          "policy.approval.action_ttl": { t2: "30m", t3: "15m" },
          "project.channel.steer_from_roles": ["owner", "validator"],
          "project.bindings.{role}": { lead: { chain: ["p1", "p2"] } },
          "policy.widen.{ruleId}": { origins: originDelta(["https://a.example", "https://b.example"]) },
        },
      },
    },
  });

  const after = mustResolve({
    ...BASE,
    layers: {
      user: {
        revision: 1,
        values: {
          "user.model_profiles.{id}": {
            p1: { provider: "claude", model: "m1", effort: "high", modelClass: "coding" },
            p2: { provider: "codex", model: "m2", effort: "high", modelClass: "coding" },
          },
        },
      },
      project: {
        revision: 2,
        values: {
          "runtime.resolve_at": "session",
          "project.skills.follow": "pinned",
          "project.parallelism.max_sessions": 4,
          "policy.approval.action_ttl": { t2: "10m", t3: "25m" },
          "project.channel.steer_from_roles": ["validator", "owner"],
          "project.bindings.{role}": { lead: { chain: ["p2", "p1"] } },
          "policy.widen.{ruleId}": { origins: originDelta(["https://b.example", "https://c.example"]) },
        },
      },
    },
  });

  const changes = diff(before, after);
  const byKey = new Map(changes.map((c) => ["member" in c.path ? `${c.path.key}:${c.path.member}` : c.path.key, c]));

  // Set permutation on steer_from_roles produces no diff entry.
  assert.equal(byKey.has("project.channel.steer_from_roles"), false);
  // Conditional apply point: runtime.resolve_at=session shifts project.skills.follow to next_session.
  assert.deepEqual(byKey.get("project.skills.follow")?.applyPoints, ["next_session"]);
  assert.equal(byKey.get("project.skills.follow")?.direction, "unordered");
  // Tightening capacity applies at next_dispatch.
  assert.equal(byKey.get("project.parallelism.max_sessions")?.direction, "tighten");
  assert.deepEqual(byKey.get("project.parallelism.max_sessions")?.applyPoints, ["next_dispatch"]);
  // Mixed componentwise TTL (t2 tightened, t3 loosened) and mixed trusted_origins (a removed, c added) include both tighten and loosen points.
  assert.equal(byKey.get("policy.approval.action_ttl")?.direction, "mixed");
  assert.deepEqual(byKey.get("policy.approval.action_ttl")?.applyPoints, ["next_tool_call", "next_session"]);
  assert.equal(byKey.get("research.trusted_origins")?.direction, "mixed");
  assert.deepEqual(byKey.get("research.trusted_origins")?.applyPoints, [
    "next_tool_call",
    "next_egress",
    "next_session",
  ]);
  // Ordered binding chain permutation IS detected at next_session.
  assert.equal(byKey.get("project.bindings.{role}:lead")?.direction, "unordered");
  assert.deepEqual(byKey.get("project.bindings.{role}:lead")?.applyPoints, ["next_session"]);
});
