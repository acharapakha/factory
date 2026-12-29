import { describe, expect, it } from "bun:test";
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
import { accept, CORE_ROLES, HOST_DEFAULTS, refusal } from "./fixtures.ts";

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
const HOSTS = HOST_DEFAULTS.providers;
const OFF = { adapter: "disabled", image: "disabled" };
const snap = (bindings: RoleBindingMap, profiles = PROFILES, hostProviders = HOSTS): BindingChange["before"] => ({
  bindings,
  profiles,
  hostProviders,
});
const stepRev = (s: SettingsRevisionState, e: SettingsRevisionEvent): SettingsRevisionState =>
  accept(settingsRevisionTransition, s, e).state;

describe("bindings", () => {
  // Why: every revision write must reject agent callers, invalid patches, floor violations, missing proofs, stale revisions and empty active bindings, and treat committed/rejected as final.
  it("settingsRevisionTransition enforces draft, step-up and concurrency guards and final states", () => {
    const draft: SettingsRevisionState = { tag: "draft_patch" };
    for (const [actorKind, valid, floorValid, widenGate, reason] of [
      ["agent", true, true, "none", "FORBIDDEN_AGENT_CONFIG_WRITE"],
      ["owner", false, true, "t3", "SETTINGS_VALIDATION_FAILED"],
      ["owner", true, false, "none", "INVARIANT_FLOOR_VIOLATION"],
    ] as const) {
      expect(stepRev(draft, { type: "draft_checked", actorKind, valid, floorValid, widenGate })).toStrictEqual({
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
    expect(cite).toStrictEqual({ tag: "awaiting_step_up", widenGate: "t3_citation" });
    expect(stepRev(cite, { type: "step_up_result", stepUpVerified: true, grantVerified: false })).toStrictEqual({
      tag: "rejected",
      reason: "STEP_UP_OR_CITATION_REQUIRED",
    });
    const conc = stepRev(cite, { type: "step_up_result", stepUpVerified: true, grantVerified: true });
    expect(conc).toStrictEqual({ tag: "validating_concurrency" });
    expect(
      stepRev(conc, {
        type: "concurrency_checked",
        revisionMatches: false,
        activeBindingsNonEmpty: true,
        nextRevision: 2,
      }),
    ).toStrictEqual({ tag: "rejected", reason: "stale_revision" });
    expect(
      stepRev(conc, {
        type: "concurrency_checked",
        revisionMatches: true,
        activeBindingsNonEmpty: false,
        nextRevision: 2,
      }),
    ).toStrictEqual({ tag: "rejected", reason: "EMPTY_ACTIVE_BINDING" });
    const done = stepRev(conc, {
      type: "concurrency_checked",
      revisionMatches: true,
      activeBindingsNonEmpty: true,
      nextRevision: 4,
    });
    expect(done).toStrictEqual({ tag: "committed", revision: 4 });
    if (
      refusal(settingsRevisionTransition, done, { type: "step_up_result", stepUpVerified: true, grantVerified: true })
        ?.rejected !== "invalid_transition"
    )
      expect.unreachable();
  });

  // Why: immediate and tightening obligations apply live, whereas loosening and deferred edits queue until reached or superseded by a newer revision.
  it("settingsApplyTransition classifies live versus queued obligations and enforces final outcomes", () => {
    const imm: SettingsApplyState = { tag: "pending", key: "policy.hard_deny", point: "immediate" };
    const live = accept(settingsApplyTransition, imm, { type: "apply_classified", direction: "unordered" }).state;
    const sess: SettingsApplyState = { tag: "pending", key: "research.sensitive_web", point: "next_session" };
    if (
      accept(settingsApplyTransition, sess, { type: "apply_classified", direction: "tighten" }).state.tag !==
      "applied_live"
    )
      expect.unreachable();
    const queued = accept(settingsApplyTransition, sess, { type: "apply_classified", direction: "loosen" }).state;
    const activated = accept(settingsApplyTransition, queued, { type: "apply_point_reached" }).state;
    const superseded = accept(settingsApplyTransition, queued, { type: "newer_revision_committed" }).state;
    expect([live.tag, queued.tag, activated.tag, superseded.tag]).toStrictEqual([
      "applied_live",
      "queued",
      "activated",
      "superseded",
    ]);
    for (const s of [live, activated, superseded])
      if (refusal(settingsApplyTransition, s, { type: "apply_point_reached" })?.rejected !== "invalid_transition")
        expect.unreachable();
  });

  // Why: removing a provider with stop_now while runs are live fences once per affected item and finishes only after fencing and ask redirection complete; a drain can still be escalated.
  it("bindingRemovalTransition fences on stop_now, drains by default and escalates", () => {
    const active: BindingRemovalState = {
      tag: "active",
      role: "lead",
      removedProviders: ["codex"],
      affectedRunIds: ["r1", "r2"],
      affectedItemIds: ["i1", "i1"],
    };
    if (
      refusal(bindingRemovalTransition, active, { type: "removal_committed", successorChain: [], mode: "stop_now" })
        ?.rejected !== "invalid_transition"
    )
      expect.unreachable();
    const fence = [{ type: "dispatch_stop_fences", role: "lead", itemIds: ["i1"], reason: "binding_removed" }];
    const stop = accept(bindingRemovalTransition, active, {
      type: "removal_committed",
      successorChain: ["c1"],
      mode: "stop_now",
    });
    expect<unknown>([stop.state.tag, stop.effects]).toStrictEqual(["stopping", fence]);
    if (refusal(bindingRemovalTransition, stop.state, { type: "all_runs_terminal" })?.rejected !== "invalid_transition")
      expect.unreachable();
    if (
      accept(bindingRemovalTransition, stop.state, { type: "all_fenced_and_asks_redirected" }).state.tag !== "updated"
    )
      expect.unreachable();

    const drain = accept(bindingRemovalTransition, active, {
      type: "removal_committed",
      successorChain: ["c1"],
      mode: "drain",
    });
    expect([drain.state.tag, drain.effects]).toStrictEqual(["draining", []]);
    if (accept(bindingRemovalTransition, drain.state, { type: "all_runs_terminal" }).state.tag !== "updated")
      expect.unreachable();
    const esc = accept(bindingRemovalTransition, drain.state, { type: "stop_now_requested" });
    expect<unknown>([esc.state.tag, esc.effects]).toStrictEqual(["stopping", fence]);
  });

  // Why: reordering profiles or dropping one of two profiles on the same provider changes selection only, and removing a provider with zero affected runs commits directly with no removal machine.
  it("validateBindingChange distinguishes same-provider selection edits, zero-run removals and live-run removals", () => {
    const before = snap({ lead: { chain: ["c1", "c2", "x1"] }, architect: { chain: ["ca"] } });
    const runOn = (provider: "claude" | "codex"): readonly RoleUse[] => [
      { role: "lead", runs: [{ runId: "r1", itemId: "i1", provider }] },
    ];
    const changeTo = (bindings: RoleBindingMap, uses: readonly RoleUse[], mode?: "drain" | "stop_now") =>
      validateBindingChange({ before, after: snap(bindings), ...(mode ? { mode } : {}), roles: CORE_ROLES }, uses);

    const reord = changeTo({ lead: { chain: ["x1", "c2"] }, architect: { chain: ["ca"] } }, runOn("claude"));
    if (!reord.ok) expect.unreachable();
    expect(reord.value).toStrictEqual({ removals: [], selectionChangedRoles: ["lead"] });

    const zero = changeTo({ lead: { chain: ["c2"] } }, runOn("claude"));
    if (!zero.ok) expect.unreachable();
    expect(zero.value.removals.map((r) => [r.role, r.removedProviders, r.machine])).toStrictEqual([
      ["architect", ["claude"], undefined],
      ["lead", ["codex"], undefined],
    ]);

    const live = changeTo({ lead: { chain: ["c2"] } }, runOn("codex"), "stop_now");
    if (!live.ok) expect.unreachable();
    const plan = live.value.removals.find((r) => r.role === "lead");
    expect([plan?.machine?.tag, plan?.effects]).toStrictEqual([
      "stopping",
      [{ type: "dispatch_stop_fences", role: "lead", itemIds: ["i1"], reason: "binding_removed" }],
    ]);
  });

  // Why: invalid chains, empty required bindings, model-class mismatches, unsatisfiable diversity and reintroduced providers in narrower scopes must fail closed before commit.
  it("validateBindingChange rejects broken chains, empty required roles, unsatisfiable diversity and reintroduced providers", () => {
    const base = snap({ lead: { chain: ["c1", "x1"] } });
    const tri: RoleBindingMap = {
      lead: { chain: ["c1", "x1"], distinct_provider_from: "validator" },
      validator: { chain: ["cr", "xr"], distinct_provider_from: "architect" },
      architect: { chain: ["ca", "xa"], distinct_provider_from: "lead" },
    };
    const reAdd: Partial<BindingChange> = {
      before: snap({ lead: { chain: ["c1"] } }),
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
        { after: snap({ lead: { chain: ["x1"] } }, PROFILES, { ...HOSTS, codex: OFF }) },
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
      [
        "project distinction left out",
        { lead: { chain: ["c1"] }, validator: { chain: ["cr"] } },
        [],
        "UNSATISFIABLE_DIVERSITY",
        {
          projectBindings: {
            lead: { chain: ["c1"], distinct_provider_from: "validator" },
            validator: { chain: ["cr"] },
          },
        },
      ],
      [
        "project distinction replaced",
        { lead: { chain: ["c1"], distinct_provider_from: "architect" } },
        [],
        "DISTINCTION_REPLACED",
        { projectBindings: { lead: { chain: ["c1"], distinct_provider_from: "validator" } } },
      ],
      [
        "role the project never bound",
        { lead: { chain: ["c1"] }, validator: { chain: ["xr"] } },
        [],
        "REMOVED_PROVIDER_REINTRODUCED",
        { projectBindings: { lead: { chain: ["c1"] } } },
      ],
      ["reintroduced", { lead: { chain: ["x1"] } }, [{ role: "lead" }], "REMOVED_PROVIDER_REINTRODUCED", reAdd],
    ];
    for (const [name, bindings, uses, code, extra] of rows) {
      const res = validateBindingChange({ before: base, after: snap(bindings), roles: CORE_ROLES, ...extra }, uses);
      expect(res.ok, name).toBe(false);
      if (!res.ok) expect<unknown>(res.error.code, name).toBe(code);
    }
    const okAfter = snap({
      lead: { chain: ["c1", "x1"] },
      validator: { chain: ["cr"], distinct_provider_from: "lead" },
    });
    if (
      validateBindingChange({ before: base, after: okAfter, roles: CORE_ROLES }, [
        { role: "lead" },
        { role: "validator" },
      ]).ok !== true
    )
      expect.unreachable();
  });

  // Why: a provider turned off on the host leaves its live runs behind exactly as a dropped profile does; planning nothing would keep them running on it.
  it("validateBindingChange plans the removal of a provider the host turned off", () => {
    const bindings = { lead: { chain: ["c1", "x1"] } };
    const uses: readonly RoleUse[] = [{ role: "lead", runs: [{ runId: "r1", itemId: "i1", provider: "codex" }] }];
    const off = snap(bindings, PROFILES, { ...HOSTS, codex: OFF });
    const res = validateBindingChange({ before: snap(bindings), after: off, roles: CORE_ROLES }, uses);
    if (!res.ok) expect.unreachable();
    expect(res.value.removals.map((r) => [r.role, r.removedProviders, r.affectedRunIds, r.machine?.tag])).toStrictEqual(
      [["lead", ["codex"], ["r1"], "draining"]],
    );
    const still = validateBindingChange({ before: off, after: off, roles: CORE_ROLES }, uses);
    expect(still, "already off").toStrictEqual({ ok: true, value: { removals: [], selectionChangedRoles: [] } });
  });

  // Why: a role's selection is what its chain resolves to; a changed profile or a dropped provider distinction with the same chain ids must not pass as no change.
  it("validateBindingChange reports a selection change behind unchanged chain ids", () => {
    const lead = { lead: { chain: ["c1", "x1"] } };
    const c1 = mkP("claude", "coding");
    const rows: readonly [string, BindingChange["before"], BindingChange["before"]][] = [
      ["profiles swap providers", snap(lead), snap(lead, { ...PROFILES, c1: mkP("codex", "coding"), x1: c1 })],
      ["another model", snap(lead), snap(lead, { ...PROFILES, c1: { ...c1, model: "other" } })],
      ["distinction dropped", snap({ lead: { ...lead.lead, distinct_provider_from: "validator" } }), snap(lead)],
    ];
    for (const [name, before, after] of rows)
      expect(validateBindingChange({ before, after, roles: CORE_ROLES }, []), name).toStrictEqual({
        ok: true,
        value: { removals: [], selectionChangedRoles: ["lead"] },
      });
  });
});
