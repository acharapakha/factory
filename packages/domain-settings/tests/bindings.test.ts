import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type BindingChange,
  type BindingRemovalState,
  bindingRemovalTransition,
  type ModelProfileMap,
  type RoleBindingMap,
  type RoleUse,
  type SettingsApplyState,
  type SettingsRevisionEvent,
  type SettingsRevisionState,
  settingsApplyTransition,
  settingsRevisionTransition,
  validateBindingChange,
} from "../src/index.ts";
import { accept, CORE_ROLES, refusal } from "./fixtures.ts";

const mkP = (provider: "claude" | "codex", modelClass: ModelProfileMap[string]["modelClass"], effort = "high") => ({
  provider,
  model: `${provider}-${modelClass}`,
  effort,
  modelClass,
});
const PROFILES: ModelProfileMap = {
  c1: mkP("claude", "coding"),
  c2: mkP("claude", "coding", "medium"),
  x1: mkP("codex", "coding"),
  cr: mkP("claude", "review"),
  xr: mkP("codex", "review"),
  ca: mkP("claude", "deep_reasoning"),
  xa: mkP("codex", "deep_reasoning"),
};
const stepRev = (s: SettingsRevisionState, e: SettingsRevisionEvent): SettingsRevisionState =>
  accept(settingsRevisionTransition, s, e).state;

// Why: every revision write must reject agent callers, invalid patches, floor violations, missing proofs, stale revisions and empty active bindings, and treat committed/rejected as final.
test("settingsRevisionTransition enforces draft, step-up and concurrency guards and final states", () => {
  const draft: SettingsRevisionState = { tag: "draft_patch" };
  for (const [actorKind, valid, floorValid, widenGate, reason] of [
    ["agent", true, true, "none", "FORBIDDEN_AGENT_CONFIG_WRITE"],
    ["owner", false, true, "t3", "SETTINGS_VALIDATION_FAILED"],
    ["owner", true, false, "none", "INVARIANT_FLOOR_VIOLATION"],
  ] as const) {
    assert.deepEqual(stepRev(draft, { type: "draft_checked", actorKind, valid, floorValid, widenGate }), {
      tag: "rejected",
      reason,
    });
  }
  const cite = stepRev(draft, {
    type: "draft_checked",
    actorKind: "owner",
    valid: true,
    floorValid: true,
    widenGate: "t3_citation",
  });
  assert.deepEqual(cite, { tag: "awaiting_step_up", widenGate: "t3_citation" });
  assert.deepEqual(stepRev(cite, { type: "step_up_result", stepUpVerified: true, grantVerified: false }), {
    tag: "rejected",
    reason: "STEP_UP_OR_CITATION_REQUIRED",
  });
  const conc = stepRev(cite, { type: "step_up_result", stepUpVerified: true, grantVerified: true });
  assert.deepEqual(conc, { tag: "validating_concurrency" });
  assert.deepEqual(
    stepRev(conc, {
      type: "concurrency_checked",
      revisionMatches: false,
      activeBindingsNonEmpty: true,
      nextRevision: 2,
    }),
    { tag: "rejected", reason: "stale_revision" },
  );
  assert.deepEqual(
    stepRev(conc, {
      type: "concurrency_checked",
      revisionMatches: true,
      activeBindingsNonEmpty: false,
      nextRevision: 2,
    }),
    { tag: "rejected", reason: "EMPTY_ACTIVE_BINDING" },
  );
  const done = stepRev(conc, {
    type: "concurrency_checked",
    revisionMatches: true,
    activeBindingsNonEmpty: true,
    nextRevision: 4,
  });
  assert.deepEqual(done, { tag: "committed", revision: 4 });
  assert.equal(
    refusal(settingsRevisionTransition, done, { type: "step_up_result", stepUpVerified: true, grantVerified: true })
      ?.rejected,
    "invalid_transition",
  );
});

// Why: immediate and tightening obligations apply live, whereas loosening and deferred edits queue until reached or superseded by a newer revision.
test("settingsApplyTransition classifies live versus queued obligations and enforces final outcomes", () => {
  const imm: SettingsApplyState = { tag: "pending", key: "policy.hard_deny", point: "immediate" };
  const live = accept(settingsApplyTransition, imm, { type: "apply_classified", direction: "unordered" }).state;
  const sess: SettingsApplyState = { tag: "pending", key: "research.sensitive_web", point: "next_session" };
  assert.equal(
    accept(settingsApplyTransition, sess, { type: "apply_classified", direction: "tighten" }).state.tag,
    "applied_live",
  );
  const queued = accept(settingsApplyTransition, sess, { type: "apply_classified", direction: "loosen" }).state;
  const activated = accept(settingsApplyTransition, queued, { type: "apply_point_reached" }).state;
  const superseded = accept(settingsApplyTransition, queued, { type: "newer_revision_committed" }).state;
  assert.deepEqual(
    [live.tag, queued.tag, activated.tag, superseded.tag],
    ["applied_live", "queued", "activated", "superseded"],
  );
  for (const s of [live, activated, superseded])
    assert.equal(refusal(settingsApplyTransition, s, { type: "apply_point_reached" })?.rejected, "invalid_transition");
});

// Why: removing a provider with stop_now while runs are live commits the revision, applies live exclusion, fences once per affected item and finishes only after fencing and ask redirection complete.
test("replays provider removal with stop_now and drain escalation across the settings machines", () => {
  const r1 = stepRev(
    { tag: "draft_patch" },
    { type: "draft_checked", actorKind: "owner", valid: true, floorValid: true, widenGate: "none" },
  );
  assert.deepEqual(
    stepRev(r1, { type: "concurrency_checked", revisionMatches: true, activeBindingsNonEmpty: true, nextRevision: 5 }),
    { tag: "committed", revision: 5 },
  );
  const app = accept(
    settingsApplyTransition,
    { tag: "pending", key: "project.bindings.{role}", point: "next_session" },
    { type: "apply_classified", direction: "tighten" },
  );
  assert.equal(app.state.tag, "applied_live");

  const active: BindingRemovalState = {
    tag: "active",
    role: "lead",
    removedProviders: ["codex"],
    affectedRunIds: ["r1", "r2"],
    affectedItemIds: ["i1", "i1"],
  };
  assert.equal(
    refusal(bindingRemovalTransition, active, { type: "removal_committed", successorChain: [], mode: "stop_now" })
      ?.rejected,
    "invalid_transition",
  );
  const fence = [{ type: "dispatch_stop_fences", role: "lead", itemIds: ["i1"], reason: "binding_removed" }];
  const stop = accept(bindingRemovalTransition, active, {
    type: "removal_committed",
    successorChain: ["c1"],
    mode: "stop_now",
  });
  assert.deepEqual([stop.state.tag, stop.effects], ["stopping", fence]);
  assert.equal(
    refusal(bindingRemovalTransition, stop.state, { type: "all_runs_terminal" })?.rejected,
    "invalid_transition",
  );
  assert.equal(
    accept(bindingRemovalTransition, stop.state, { type: "all_fenced_and_asks_redirected" }).state.tag,
    "updated",
  );

  const drain = accept(bindingRemovalTransition, active, {
    type: "removal_committed",
    successorChain: ["c1"],
    mode: "drain",
  });
  assert.deepEqual([drain.state.tag, drain.effects], ["draining", []]);
  assert.equal(accept(bindingRemovalTransition, drain.state, { type: "all_runs_terminal" }).state.tag, "updated");
  const esc = accept(bindingRemovalTransition, drain.state, { type: "stop_now_requested" });
  assert.deepEqual([esc.state.tag, esc.effects], ["stopping", fence]);
});

// Why: reordering profiles or dropping one of two profiles on the same provider changes selection only, and removing a provider with zero affected runs commits directly with no removal machine.
test("validateBindingChange distinguishes same-provider selection edits, zero-run removals and live-run removals", () => {
  const before = {
    bindings: { lead: { chain: ["c1", "c2", "x1"] }, architect: { chain: ["ca"] } },
    profiles: PROFILES,
  };
  const runOn = (provider: "claude" | "codex"): readonly RoleUse[] => [
    { role: "lead", runs: [{ runId: "r1", itemId: "i1", provider }] },
  ];
  const changeTo = (bindings: RoleBindingMap, uses: readonly RoleUse[], mode?: "drain" | "stop_now") =>
    validateBindingChange(
      { before, after: { bindings, profiles: PROFILES }, ...(mode ? { mode } : {}), roles: CORE_ROLES },
      uses,
    );

  const reord = changeTo({ lead: { chain: ["x1", "c2"] }, architect: { chain: ["ca"] } }, runOn("claude"));
  assert.ok(reord.ok);
  assert.deepEqual(reord.value, { removals: [], selectionChangedRoles: ["lead"] });

  const zero = changeTo({ lead: { chain: ["c2"] } }, runOn("claude"));
  assert.ok(zero.ok);
  assert.deepEqual(
    zero.value.removals.map((r) => [r.role, r.removedProviders, r.machine]),
    [
      ["architect", ["claude"], undefined],
      ["lead", ["codex"], undefined],
    ],
  );

  const live = changeTo({ lead: { chain: ["c2"] } }, runOn("codex"), "stop_now");
  assert.ok(live.ok);
  const plan = live.value.removals.find((r) => r.role === "lead");
  assert.deepEqual(
    [plan?.machine?.tag, plan?.effects],
    ["stopping", [{ type: "dispatch_stop_fences", role: "lead", itemIds: ["i1"], reason: "binding_removed" }]],
  );
});

// Why: invalid chains, empty required bindings, model-class mismatches, unsatisfiable diversity and reintroduced providers in narrower scopes must fail closed before commit.
test("validateBindingChange rejects broken chains, empty required roles, unsatisfiable diversity and reintroduced providers", () => {
  const base = { bindings: { lead: { chain: ["c1", "x1"] } }, profiles: PROFILES };
  const off = { adapter: "disabled", image: "disabled" };
  const hostOff = { claude: { adapter: "claude", image: "img:1" }, codex: off, agy: off };
  const tri: RoleBindingMap = {
    lead: { chain: ["c1", "x1"], distinct_provider_from: "validator" },
    validator: { chain: ["cr", "xr"], distinct_provider_from: "architect" },
    architect: { chain: ["ca", "xa"], distinct_provider_from: "lead" },
  };
  const reAdd: Partial<BindingChange> = {
    before: { bindings: { lead: { chain: ["c1"] } }, profiles: PROFILES },
    projectBindings: { lead: { chain: ["c1", "c2"] } },
  };
  const rows: readonly [string, RoleBindingMap, readonly RoleUse[], string, Partial<BindingChange>?][] = [
    ["empty chain", { lead: { chain: [] } }, [{ role: "lead" }], "EMPTY_ACTIVE_BINDING"],
    ["missing role", {}, [{ role: "lead" }], "EMPTY_ACTIVE_BINDING"],
    [
      "disabled host",
      { lead: { chain: ["x1"] } },
      [{ role: "lead" }],
      "EMPTY_ACTIVE_BINDING",
      { hostProviders: hostOff },
    ],
    ["duplicate", { lead: { chain: ["c1", "c1"] } }, [], "DUPLICATE_PROFILE"],
    ["unknown profile", { lead: { chain: ["missing"] } }, [], "UNKNOWN_PROFILE"],
    ["unknown role", { wizard: { chain: ["c1"] } }, [], "UNKNOWN_ROLE"],
    ["class mismatch", { validator: { chain: ["c1"] } }, [], "MODEL_CLASS_MISMATCH"],
    ["self distinct", { lead: { chain: ["c1"], distinct_provider_from: "lead" } }, [], "SELF_DISTINCTION"],
    [
      "2-role 1-prov",
      { lead: { chain: ["c1"] }, validator: { chain: ["cr"], distinct_provider_from: "lead" } },
      [],
      "UNSATISFIABLE_DIVERSITY",
    ],
    ["3-role triangle", tri, [], "UNSATISFIABLE_DIVERSITY"],
    ["reintroduced", { lead: { chain: ["x1"] } }, [{ role: "lead" }], "REMOVED_PROVIDER_REINTRODUCED", reAdd],
  ];
  for (const [name, bindings, uses, code, extra] of rows) {
    const res = validateBindingChange(
      { before: base, after: { bindings, profiles: PROFILES }, roles: CORE_ROLES, ...extra },
      uses,
    );
    assert.equal(res.ok, false, name);
    if (!res.ok) assert.equal(res.error.code, code, name);
  }
  const okAfter = {
    bindings: { lead: { chain: ["c1", "x1"] }, validator: { chain: ["cr"], distinct_provider_from: "lead" } },
    profiles: PROFILES,
  };
  assert.equal(
    validateBindingChange({ before: base, after: okAfter, roles: CORE_ROLES }, [
      { role: "lead" },
      { role: "validator" },
    ]).ok,
    true,
  );
});
