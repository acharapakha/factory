import assert from "node:assert/strict";
import { test } from "node:test";
import type { RoleDefinition } from "@acharapakha/factory-contracts";
import {
  type BindingChange,
  type BindingRemovalState,
  bindingRemovalTransition,
  type ModelProfileMap,
  type RoleUse,
  type SettingsApplyState,
  type SettingsRevisionState,
  settingsApplyTransition,
  settingsRevisionTransition,
  validateBindingChange,
} from "../src/index.ts";
import { accept, refusal } from "./fixtures.ts";

const ROLES: readonly RoleDefinition[] = [
  {
    schemaVersion: 1,
    roleId: "lead",
    description: "Primary implementer.",
    modelClass: "coding",
    writeAccess: "task_branch",
    independentContext: false,
    quorumEligible: true,
    discretionaryEgress: "forbidden",
    modes: ["default"],
    skills: ["implement"],
    tools: ["pipeline_send"],
    permittedEffectClasses: ["git_push"],
  },
  {
    schemaVersion: 1,
    roleId: "validator",
    description: "Independent reviewer.",
    modelClass: "review",
    writeAccess: "none",
    independentContext: true,
    quorumEligible: true,
    discretionaryEgress: "forbidden",
    modes: ["default"],
    skills: ["code-review"],
    tools: ["pipeline_send"],
    permittedEffectClasses: [],
  },
  {
    schemaVersion: 1,
    roleId: "architect",
    description: "Planner.",
    modelClass: "deep_reasoning",
    writeAccess: "artifacts_only",
    independentContext: true,
    quorumEligible: true,
    discretionaryEgress: "forbidden",
    modes: ["default"],
    skills: ["to-spec"],
    tools: ["pipeline_send"],
    permittedEffectClasses: ["plan_publication"],
  },
];

const PROFILES: ModelProfileMap = {
  "claude-opus": { provider: "claude", model: "claude-opus", effort: "high", modelClass: "coding" },
  "claude-sonnet": { provider: "claude", model: "claude-sonnet", effort: "medium", modelClass: "coding" },
  "codex-code": { provider: "codex", model: "codex-main", effort: "high", modelClass: "coding" },
  "claude-review": { provider: "claude", model: "claude-review", effort: "high", modelClass: "review" },
  "codex-review": { provider: "codex", model: "codex-review", effort: "high", modelClass: "review" },
  "claude-arch": { provider: "claude", model: "claude-arch", effort: "high", modelClass: "deep_reasoning" },
  "codex-arch": { provider: "codex", model: "codex-arch", effort: "high", modelClass: "deep_reasoning" },
};

// Why: every revision write must reject agent callers, invalid patches, floor violations, missing proofs, stale revisions and empty active bindings, and treat committed/rejected as final.
test("settingsRevisionTransition enforces draft, step-up and concurrency guards and final states", () => {
  const draft: SettingsRevisionState = { tag: "draft_patch" };

  for (const [event, reason] of [
    [
      { type: "draft_checked", actorKind: "agent", valid: true, floorValid: true, widenGate: "none" },
      "FORBIDDEN_AGENT_CONFIG_WRITE",
    ],
    [
      { type: "draft_checked", actorKind: "owner", valid: false, floorValid: true, widenGate: "t3" },
      "SETTINGS_VALIDATION_FAILED",
    ],
    [
      { type: "draft_checked", actorKind: "owner", valid: true, floorValid: false, widenGate: "none" },
      "INVARIANT_FLOOR_VIOLATION",
    ],
  ] as const) {
    assert.deepEqual(accept(settingsRevisionTransition, draft, event).state, { tag: "rejected", reason });
  }

  const awaitingCite = accept(settingsRevisionTransition, draft, {
    type: "draft_checked",
    actorKind: "owner",
    valid: true,
    floorValid: true,
    widenGate: "t3_citation",
  }).state;
  assert.deepEqual(awaitingCite, { tag: "awaiting_step_up", widenGate: "t3_citation" });
  assert.deepEqual(
    accept(settingsRevisionTransition, awaitingCite, {
      type: "step_up_result",
      stepUpVerified: true,
      grantVerified: false,
    }).state,
    { tag: "rejected", reason: "STEP_UP_OR_CITATION_REQUIRED" },
  );

  const concurrency = accept(settingsRevisionTransition, awaitingCite, {
    type: "step_up_result",
    stepUpVerified: true,
    grantVerified: true,
  }).state;
  assert.deepEqual(concurrency, { tag: "validating_concurrency" });
  assert.deepEqual(
    accept(settingsRevisionTransition, concurrency, {
      type: "concurrency_checked",
      revisionMatches: false,
      activeBindingsNonEmpty: true,
      nextRevision: 2,
    }).state,
    { tag: "rejected", reason: "stale_revision" },
  );
  assert.deepEqual(
    accept(settingsRevisionTransition, concurrency, {
      type: "concurrency_checked",
      revisionMatches: true,
      activeBindingsNonEmpty: false,
      nextRevision: 2,
    }).state,
    { tag: "rejected", reason: "EMPTY_ACTIVE_BINDING" },
  );

  const committed = accept(settingsRevisionTransition, concurrency, {
    type: "concurrency_checked",
    revisionMatches: true,
    activeBindingsNonEmpty: true,
    nextRevision: 4,
  }).state;
  assert.deepEqual(committed, { tag: "committed", revision: 4 });
  assert.equal(
    refusal(settingsRevisionTransition, committed, {
      type: "step_up_result",
      stepUpVerified: true,
      grantVerified: true,
    })?.rejected,
    "invalid_transition",
  );
});

// Why: immediate and tightening obligations apply live, whereas loosening and deferred edits queue until reached or superseded by a newer revision.
test("settingsApplyTransition classifies live versus queued obligations and enforces final outcomes", () => {
  const immediate: SettingsApplyState = { tag: "pending", key: "policy.hard_deny", point: "immediate" };
  const live = accept(settingsApplyTransition, immediate, { type: "apply_classified", direction: "unordered" }).state;
  assert.equal(live.tag, "applied_live");

  const sessionBound: SettingsApplyState = { tag: "pending", key: "research.sensitive_web", point: "next_session" };
  assert.equal(
    accept(settingsApplyTransition, sessionBound, { type: "apply_classified", direction: "tighten" }).state.tag,
    "applied_live",
  );
  const queued = accept(settingsApplyTransition, sessionBound, { type: "apply_classified", direction: "loosen" }).state;
  assert.equal(queued.tag, "queued");

  const activated = accept(settingsApplyTransition, queued, { type: "apply_point_reached" }).state;
  assert.equal(activated.tag, "activated");
  const superseded = accept(settingsApplyTransition, queued, { type: "newer_revision_committed" }).state;
  assert.equal(superseded.tag, "superseded");

  for (const terminal of [live, activated, superseded]) {
    assert.equal(
      refusal(settingsApplyTransition, terminal, { type: "apply_point_reached" })?.rejected,
      "invalid_transition",
    );
  }
});

// Why: removing a provider with stop_now while runs are live commits the revision, applies live exclusion, fences once per affected item and finishes only after fencing and ask redirection complete.
test("replays provider removal with stop_now and drain escalation across the settings machines", () => {
  const rev0: SettingsRevisionState = { tag: "draft_patch" };
  const rev1 = accept(settingsRevisionTransition, rev0, {
    type: "draft_checked",
    actorKind: "owner",
    valid: true,
    floorValid: true,
    widenGate: "none",
  }).state;
  const rev2 = accept(settingsRevisionTransition, rev1, {
    type: "concurrency_checked",
    revisionMatches: true,
    activeBindingsNonEmpty: true,
    nextRevision: 5,
  }).state;
  assert.deepEqual(rev2, { tag: "committed", revision: 5 });

  const apply0: SettingsApplyState = { tag: "pending", key: "project.bindings.{role}", point: "next_session" };
  const apply1 = accept(settingsApplyTransition, apply0, { type: "apply_classified", direction: "tighten" }).state;
  assert.equal(apply1.tag, "applied_live");

  const activeRemoval: BindingRemovalState = {
    tag: "active",
    role: "lead",
    removedProviders: ["codex"],
    affectedRunIds: ["run-1", "run-2"],
    affectedItemIds: ["item-1", "item-1"],
  };
  assert.equal(
    refusal(bindingRemovalTransition, activeRemoval, {
      type: "removal_committed",
      successorChain: [],
      mode: "stop_now",
    })?.rejected,
    "invalid_transition",
  );

  const stoppingStep = accept(bindingRemovalTransition, activeRemoval, {
    type: "removal_committed",
    successorChain: ["claude-opus"],
    mode: "stop_now",
  });
  assert.equal(stoppingStep.state.tag, "stopping");
  assert.deepEqual(stoppingStep.effects, [
    { type: "dispatch_stop_fences", role: "lead", itemIds: ["item-1"], reason: "binding_removed" },
  ]);
  assert.equal(
    refusal(bindingRemovalTransition, stoppingStep.state, { type: "all_runs_terminal" })?.rejected,
    "invalid_transition",
  );
  const updated = accept(bindingRemovalTransition, stoppingStep.state, {
    type: "all_fenced_and_asks_redirected",
  }).state;
  assert.equal(updated.tag, "updated");

  const drainingStep = accept(bindingRemovalTransition, activeRemoval, {
    type: "removal_committed",
    successorChain: ["claude-opus"],
    mode: "drain",
  });
  assert.equal(drainingStep.state.tag, "draining");
  assert.deepEqual(drainingStep.effects, []);
  assert.equal(
    accept(bindingRemovalTransition, drainingStep.state, { type: "all_runs_terminal" }).state.tag,
    "updated",
  );
  const escalated = accept(bindingRemovalTransition, drainingStep.state, { type: "stop_now_requested" });
  assert.equal(escalated.state.tag, "stopping");
  assert.deepEqual(escalated.effects, [
    { type: "dispatch_stop_fences", role: "lead", itemIds: ["item-1"], reason: "binding_removed" },
  ]);
});

// Why: reordering profiles or dropping one of two profiles on the same provider changes selection only, and removing a provider with zero affected runs commits directly with no removal machine.
test("validateBindingChange distinguishes same-provider selection edits, zero-run removals and live-run removals", () => {
  const beforeBindings = {
    lead: { chain: ["claude-opus", "claude-sonnet", "codex-code"] },
    architect: { chain: ["claude-arch"] },
  };
  const reorderAndDropDuplicateProvider: BindingChange = {
    before: { bindings: beforeBindings, profiles: PROFILES },
    after: {
      bindings: {
        lead: { chain: ["codex-code", "claude-sonnet"] },
        architect: { chain: ["claude-arch"] },
      },
      profiles: PROFILES,
    },
    roles: ROLES,
  };
  const liveClaudeUses: readonly RoleUse[] = [
    { role: "lead", runs: [{ runId: "run-1", itemId: "item-1", provider: "claude" }] },
  ];
  const reordered = validateBindingChange(reorderAndDropDuplicateProvider, liveClaudeUses);
  assert.ok(reordered.ok);
  assert.deepEqual(reordered.value, { removals: [], selectionChangedRoles: ["lead"] });

  // Zero affected runs (including deleting an unused role `architect` and dropping `codex` when only `claude` has a live run).
  const zeroAffected = validateBindingChange(
    {
      before: { bindings: beforeBindings, profiles: PROFILES },
      after: {
        bindings: { lead: { chain: ["claude-sonnet"] } },
        profiles: PROFILES,
      },
      roles: ROLES,
    },
    liveClaudeUses,
  );
  assert.ok(zeroAffected.ok);
  assert.deepEqual(zeroAffected.value.removals, [
    {
      role: "architect",
      removedProviders: ["claude"],
      mode: "drain",
      affectedRunIds: [],
      affectedItemIds: [],
      effects: [],
    },
    {
      role: "lead",
      removedProviders: ["codex"],
      mode: "drain",
      affectedRunIds: [],
      affectedItemIds: [],
      effects: [],
    },
  ]);
  for (const plan of zeroAffected.value.removals) assert.equal(plan.machine, undefined);

  // Live run on the removed provider starts binding_removal in stopping mode when stop_now is selected.
  const liveCodex = validateBindingChange(
    {
      before: { bindings: beforeBindings, profiles: PROFILES },
      after: { bindings: { lead: { chain: ["claude-sonnet"] } }, profiles: PROFILES },
      mode: "stop_now",
      roles: ROLES,
    },
    [{ role: "lead", runs: [{ runId: "run-9", itemId: "item-9", provider: "codex" }] }],
  );
  assert.ok(liveCodex.ok);
  const leadPlan = liveCodex.value.removals.find((r) => r.role === "lead");
  assert.equal(leadPlan?.machine?.tag, "stopping");
  assert.deepEqual(leadPlan?.effects, [
    { type: "dispatch_stop_fences", role: "lead", itemIds: ["item-9"], reason: "binding_removed" },
  ]);
});

// Why: invalid chains, empty required bindings, model-class mismatches, unsatisfiable diversity and reintroduced providers in narrower scopes must fail closed before commit.
test("validateBindingChange rejects broken chains, empty required roles, unsatisfiable diversity and reintroduced providers", () => {
  const base = { bindings: { lead: { chain: ["claude-opus", "codex-code"] } }, profiles: PROFILES };

  const cases: readonly {
    readonly name: string;
    readonly change: BindingChange;
    readonly uses: readonly RoleUse[];
    readonly expected: string;
  }[] = [
    {
      name: "empty chain on required role",
      change: { before: base, after: { bindings: { lead: { chain: [] } }, profiles: PROFILES }, roles: ROLES },
      uses: [{ role: "lead" }],
      expected: "EMPTY_ACTIVE_BINDING",
    },
    {
      name: "missing binding on required role",
      change: { before: base, after: { bindings: {}, profiles: PROFILES }, roles: ROLES },
      uses: [{ role: "lead" }],
      expected: "EMPTY_ACTIVE_BINDING",
    },
    {
      name: "all profiles on disabled host provider for required role",
      change: {
        before: base,
        after: { bindings: { lead: { chain: ["codex-code"] } }, profiles: PROFILES },
        roles: ROLES,
        hostProviders: {
          claude: { adapter: "claude", image: "img:1" },
          codex: { adapter: "disabled", image: "disabled" },
          agy: { adapter: "disabled", image: "disabled" },
        },
      },
      uses: [{ role: "lead" }],
      expected: "EMPTY_ACTIVE_BINDING",
    },
    {
      name: "duplicate profile in chain",
      change: {
        before: base,
        after: { bindings: { lead: { chain: ["claude-opus", "claude-opus"] } }, profiles: PROFILES },
        roles: ROLES,
      },
      uses: [],
      expected: "DUPLICATE_PROFILE",
    },
    {
      name: "dangling profile reference",
      change: {
        before: base,
        after: { bindings: { lead: { chain: ["missing-profile"] } }, profiles: PROFILES },
        roles: ROLES,
      },
      uses: [],
      expected: "UNKNOWN_PROFILE",
    },
    {
      name: "unknown role",
      change: {
        before: base,
        after: { bindings: { wizard: { chain: ["claude-opus"] } }, profiles: PROFILES },
        roles: ROLES,
      },
      uses: [],
      expected: "UNKNOWN_ROLE",
    },
    {
      name: "profile outside role modelClass",
      change: {
        before: base,
        after: { bindings: { validator: { chain: ["claude-opus"] } }, profiles: PROFILES },
        roles: ROLES,
      },
      uses: [],
      expected: "MODEL_CLASS_MISMATCH",
    },
    {
      name: "self distinction",
      change: {
        before: base,
        after: {
          bindings: { lead: { chain: ["claude-opus"], distinct_provider_from: "lead" } },
          profiles: PROFILES,
        },
        roles: ROLES,
      },
      uses: [],
      expected: "SELF_DISTINCTION",
    },
    {
      name: "unsatisfiable two-role diversity on one provider",
      change: {
        before: base,
        after: {
          bindings: {
            lead: { chain: ["claude-opus"] },
            validator: { chain: ["claude-review"], distinct_provider_from: "lead" },
          },
          profiles: PROFILES,
        },
        roles: ROLES,
      },
      uses: [],
      expected: "UNSATISFIABLE_DIVERSITY",
    },
    {
      name: "unsatisfiable three-role diversity triangle over two providers",
      change: {
        before: base,
        after: {
          bindings: {
            lead: { chain: ["claude-opus", "codex-code"], distinct_provider_from: "validator" },
            validator: { chain: ["claude-review", "codex-review"], distinct_provider_from: "architect" },
            architect: { chain: ["claude-arch", "codex-arch"], distinct_provider_from: "lead" },
          },
          profiles: PROFILES,
        },
        roles: ROLES,
      },
      uses: [],
      expected: "UNSATISFIABLE_DIVERSITY",
    },
    {
      name: "narrower scope override reintroducing removed provider",
      change: {
        before: { bindings: { lead: { chain: ["claude-opus"] } }, profiles: PROFILES },
        after: { bindings: { lead: { chain: ["codex-code"] } }, profiles: PROFILES },
        projectBindings: { lead: { chain: ["claude-opus", "claude-sonnet"] } },
        roles: ROLES,
      },
      uses: [{ role: "lead" }],
      expected: "REMOVED_PROVIDER_REINTRODUCED",
    },
  ];

  for (const c of cases) {
    const res = validateBindingChange(c.change, c.uses);
    assert.equal(res.ok, false, c.name);
    if (!res.ok) assert.equal(res.error.code, c.expected, c.name);
  }

  // Satisfiable diversity succeeds when one role has an alternative provider.
  const satisfiable = validateBindingChange(
    {
      before: base,
      after: {
        bindings: {
          lead: { chain: ["claude-opus", "codex-code"] },
          validator: { chain: ["claude-review"], distinct_provider_from: "lead" },
        },
        profiles: PROFILES,
      },
      roles: ROLES,
    },
    [{ role: "lead" }, { role: "validator" }],
  );
  assert.equal(satisfiable.ok, true);
});
