// The receipt of one external effect step: the effect_step machine as typed code.

import type { Id } from "@acharapakha/factory-contracts";
import { type Builders, type Instant, machine } from "@acharapakha/factory-contracts/kernel";
import { DEFAULT_BUDGET, later, reconcileBackoffMs } from "./budget.ts";
import type { EffectsEffect, StepKey } from "./effects.ts";
import { type EffectStepTransitionId, effectStepStep } from "./machines/effect_step.generated.ts";

interface Core {
  readonly stepKey: StepKey;
  /** Dispatch attempts so far; counted at `dispatch_started`. One that proved never to have left is taken back. */
  readonly attempts: number;
  /** Keep the time for a fresh owner probe even after a release or verification. */
  readonly lastDispatchAt?: Instant;
  /**
   * What the step's attempts may have done to the external system. It becomes `unknown` once a call succeeded
   * or was ambiguous, and stays so through retries, owner decisions and cancels; only an authoritative absence
   * sets it back to `not_applied`.
   */
  readonly applied: Applied;
}

/** Whether earlier attempts may have changed the external system. */
export type Applied = "not_applied" | "unknown";
interface Dispatched extends Core {
  /** When the last `dispatch_started` fact was committed. */
  readonly lastDispatchAt: Instant;
}

export type StepState =
  | ({ readonly tag: "proposed" } & Core)
  | ({ readonly tag: "authorized" } & Core)
  | ({ readonly tag: "dispatching" } & Dispatched)
  | ({ readonly tag: "observed" } & Dispatched)
  | ({ readonly tag: "uncertain" } & Dispatched)
  | ({
      readonly tag: "reconciling";
      /** `reserved` when the step came from uncertain; `consumed` when it was observed. */
      readonly invocation: "reserved" | "consumed";
      /** Unmatched probes so far in this reconciliation; sets the backoff. */
      readonly missedProbes: number;
    } & Dispatched)
  | ({ readonly tag: "verified"; readonly how: "probe" } & Core)
  | ({ readonly tag: "verified"; readonly how: "owner_adopted"; readonly decisionRef: Id } & Core)
  | ({
      readonly tag: "needs_owner";
      readonly cause: OwnerCause;
      readonly invocation: Invocation;
    } & Core)
  | ({
      readonly tag: "denied";
      /** `condition_unmet` keeps the approval; the other two do not. */
      readonly cause: "final_check_denied" | "condition_unmet" | "authorization_denied";
    } & Core)
  /** `cause` is why the step went to the owner, so the partial state can still tell a never-applied step. */
  | ({
      readonly tag: "abandoned";
      readonly decisionRef: Id;
      readonly cause: OwnerCause;
      readonly invocation: Invocation;
      /** The owner dealt with what was found themselves. What the step did stays unknown, but nobody waits for it. */
      readonly handled?: "by_hand";
    } & Core);

/**
 * Why a step waits for the owner. `retry_budget_spent` (every call rejected before any mutation) and
 * `absent_past_budget` (an authoritative absence with no budget left) prove nothing was applied.
 */
export type OwnerCause =
  | "retry_budget_spent"
  | "absent_past_budget"
  | "reconcile_budget_spent"
  | "present_conflicting"
  | "found_after_release";

/** What became of the last attempt's invocation of the step's approval scope. */
export type Invocation = "released" | "reserved" | "consumed";

export type StepEvent =
  | { readonly type: "final_check_allowed" }
  | { readonly type: "final_check_reassessment_required" }
  | { readonly type: "final_check_denied" }
  | { readonly type: "final_check_condition_unmet" }
  | { readonly type: "authorization_denied" }
  | { readonly type: "dispatch_started"; readonly at: Instant }
  | { readonly type: "dispatch_ended_without_effect" }
  | { readonly type: "call_succeeded" }
  | { readonly type: "call_failed_definitely" }
  | { readonly type: "call_never_left" }
  | { readonly type: "call_ambiguous" }
  | { readonly type: "reconcile_started" }
  | { readonly type: "round_reconcile" }
  | { readonly type: "round_absence_proved"; readonly evidenceRef: Id }
  | { readonly type: "queued_merge_verified" }
  | { readonly type: "probe_present_matching" }
  | { readonly type: "probe_present_conflicting" }
  | { readonly type: "probe_absent_authoritative"; readonly at: Instant }
  | { readonly type: "probe_absent_nonauth_or_unavailable"; readonly at: Instant }
  /** The effect is there after all, although an absence had released the step. Only together with the owner's answer. */
  | { readonly type: "found_after_release" }
  | { readonly type: "owner_adopt"; readonly decisionRef: Id }
  | { readonly type: "owner_retry"; readonly decisionRef: Id }
  | ({ readonly type: "owner_abandon"; readonly decisionRef: Id } & (
      | { readonly absenceProved?: true; readonly handled?: never }
      | { readonly absenceProved?: never; readonly handled: "by_hand" }
    ));

const core = ({ stepKey, attempts, applied, lastDispatchAt }: Core): Core => ({
  stepKey,
  attempts,
  applied,
  ...(lastDispatchAt !== undefined && { lastDispatchAt }),
});
const dispatched = ({ stepKey, attempts, applied, lastDispatchAt }: Dispatched): Dispatched => ({
  stepKey,
  attempts,
  applied,
  lastDispatchAt,
});
const none: readonly EffectsEffect[] = [];
const verifiedByProbe = (s: Core) => ({
  state: { tag: "verified", how: "probe", ...core(s) } as const,
  effects: [{ type: "record_completion", stepKey: s.stepKey, how: "probe" }] as const,
});
const foundLate = (s: Core) =>
  ({
    state: { tag: "needs_owner", cause: "found_after_release", invocation: "released", ...core(s), applied: "unknown" },
    effects: none,
  }) as const;

const guards = {
  within_retry_budget: (state: StepState) => state.attempts < DEFAULT_BUDGET.dispatchAttempts,
  invocation_unsettled: (state: StepState) =>
    state.tag === "needs_owner" && state.invocation !== "released" && state.lastDispatchAt !== undefined,
  absence_already_proved: (state: StepState) =>
    state.applied === "not_applied" &&
    (state.tag === "denied" || (state.tag === "needs_owner" && state.invocation === "released")),
  // An authoritative absence allows another dispatch only while both budgets hold.
  within_both_budgets: (state: StepState, event: StepEvent) =>
    state.tag === "reconciling" &&
    event.type === "probe_absent_authoritative" &&
    state.attempts < DEFAULT_BUDGET.dispatchAttempts &&
    event.at - state.lastDispatchAt < DEFAULT_BUDGET.reconcileWindowMs,
  within_reconcile_budget: (state: StepState, event: StepEvent) =>
    state.tag === "reconciling" &&
    event.type === "probe_absent_nonauth_or_unavailable" &&
    event.at - state.lastDispatchAt < DEFAULT_BUDGET.reconcileWindowMs,
} as const;

const build: Builders<StepState, StepEvent, EffectsEffect, EffectStepTransitionId> = {
  "proposed.final_check_allowed.authorized": (s) => ({ state: { tag: "authorized", ...core(s) }, effects: none }),
  // The authorization machine returns to evaluated on the same event; the receipt stays proposed.
  "proposed.final_check_reassessment_required.proposed": (s) => ({
    state: { tag: "proposed", ...core(s) },
    effects: none,
  }),
  "proposed.final_check_denied.denied": (s) => ({
    state: { tag: "denied", cause: "final_check_denied", ...core(s) },
    effects: none,
  }),
  "proposed.final_check_condition_unmet.denied": (s) => ({
    state: { tag: "denied", cause: "condition_unmet", ...core(s) },
    effects: none,
  }),
  "proposed.authorization_denied.denied": (s) => ({
    state: { tag: "denied", cause: "authorization_denied", ...core(s) },
    effects: none,
  }),
  "authorized.dispatch_started.dispatching": (s, e) => {
    const attempts = s.attempts + 1;
    return {
      state: { tag: "dispatching", stepKey: s.stepKey, attempts, applied: s.applied, lastDispatchAt: e.at },
      effects: [{ type: "call_connector", stepKey: s.stepKey, attempt: attempts }],
    };
  },
  // Nothing was reserved and no attempt counted; the next attempt runs a fresh final check.
  "authorized.dispatch_ended_without_effect.proposed": (s) => ({
    state: { tag: "proposed", ...core(s) },
    effects: [{ type: "release_authority", stepKey: s.stepKey }],
  }),
  "dispatching.call_succeeded.observed": (s) => ({
    state: { tag: "observed", ...dispatched(s), applied: "unknown" },
    effects: [{ type: "run_probe", stepKey: s.stepKey }],
  }),
  // Proved never to have left, so the attempt doesn't count.
  "dispatching.call_never_left.proposed": (s) => ({
    state: { tag: "proposed", ...core(s), attempts: s.attempts - 1 },
    effects: [{ type: "release_authority", stepKey: s.stepKey }],
  }),
  // Rejected before any mutation: the reserved invocation is given back, and a fresh final check is required.
  "dispatching.call_failed_definitely.proposed": (s) => ({
    state: { tag: "proposed", ...core(s) },
    effects: [{ type: "release_authority", stepKey: s.stepKey }],
  }),
  "dispatching.call_failed_definitely.needs_owner": (s) => ({
    state: { tag: "needs_owner", cause: "retry_budget_spent", invocation: "released", ...core(s) },
    effects: [{ type: "release_authority", stepKey: s.stepKey }],
  }),
  // No retry: only reconciliation can tell what happened.
  "dispatching.call_ambiguous.uncertain": (s) => ({
    state: { tag: "uncertain", ...dispatched(s), applied: "unknown" },
    effects: none,
  }),
  "uncertain.reconcile_started.reconciling": (s) => ({
    state: { tag: "reconciling", invocation: "reserved", missedProbes: 0, ...dispatched(s) },
    effects: [{ type: "run_probe", stepKey: s.stepKey }],
  }),
  "needs_owner.round_reconcile.reconciling": (s) => {
    const { invocation, lastDispatchAt } = s;
    if (invocation === "released" || lastDispatchAt === undefined) throw new Error("Missing unsettled invocation");
    return {
      state: { ...core(s), tag: "reconciling", invocation, lastDispatchAt, missedProbes: 0 },
      effects: none,
    };
  },
  "reconciling.probe_present_matching.verified": verifiedByProbe,
  "observed.probe_present_matching.verified": verifiedByProbe,
  "proposed.queued_merge_verified.verified": verifiedByProbe,
  "needs_owner.queued_merge_verified.verified": verifiedByProbe,
  "denied.queued_merge_verified.verified": verifiedByProbe,
  // Back to eligibility under the same step key. A reserved invocation is released; a consumed one stays
  // consumed, so the step needs new authority.
  "reconciling.probe_absent_authoritative.proposed": (s) => ({
    state: { tag: "proposed", ...core(s), applied: "not_applied" },
    effects: [
      s.invocation === "reserved"
        ? { type: "release_authority", stepKey: s.stepKey }
        : { type: "request_authorization", stepKey: s.stepKey, prior: "consumed" },
    ],
  }),
  "reconciling.round_absence_proved.proposed": (s) => ({
    state: { ...core(s), tag: "proposed", applied: "not_applied" },
    effects: [{ type: "release_authority", stepKey: s.stepKey }],
  }),
  "reconciling.round_absence_proved.abandoned": (s, { evidenceRef }) => ({
    state: {
      ...core(s),
      tag: "abandoned",
      decisionRef: evidenceRef,
      cause: "absent_past_budget",
      invocation: "released",
      applied: "not_applied",
    },
    effects: [{ type: "release_authority", stepKey: s.stepKey }],
  }),
  "needs_owner.round_absence_proved.abandoned": (s, { evidenceRef }) => ({
    state: {
      ...core(s),
      tag: "abandoned",
      decisionRef: evidenceRef,
      cause: s.cause,
      invocation: "released",
      applied: "not_applied",
    },
    effects: none,
  }),
  // Provably not applied, but no budget is left: the owner decides. A reserved invocation was never used.
  "reconciling.probe_absent_authoritative.needs_owner": (s) => ({
    state: {
      tag: "needs_owner",
      cause: "absent_past_budget",
      invocation: s.invocation === "reserved" ? "released" : "consumed",
      ...dispatched(s),
      applied: "not_applied",
    },
    effects: s.invocation === "reserved" ? [{ type: "release_authority", stepKey: s.stepKey }] : none,
  }),
  "reconciling.probe_absent_nonauth_or_unavailable.reconciling": (s, e) => ({
    state: { ...s, missedProbes: s.missedProbes + 1 },
    effects: [{ type: "schedule_probe", stepKey: s.stepKey, at: later(e.at, reconcileBackoffMs(s.missedProbes)) }],
  }),
  "reconciling.probe_absent_nonauth_or_unavailable.needs_owner": (s) => ({
    state: { tag: "needs_owner", cause: "reconcile_budget_spent", invocation: s.invocation, ...dispatched(s) },
    effects: none,
  }),
  "reconciling.probe_present_conflicting.needs_owner": (s) => ({
    state: { tag: "needs_owner", cause: "present_conflicting", invocation: s.invocation, ...dispatched(s) },
    effects: none,
  }),
  "observed.probe_present_conflicting.needs_owner": (s) => ({
    state: { tag: "needs_owner", cause: "present_conflicting", invocation: "consumed", ...dispatched(s) },
    effects: none,
  }),
  // The call reported success but the probe does not see it yet: reconcile, never assume.
  "observed.probe_absent_authoritative.reconciling": (s, e) => ({
    state: { tag: "reconciling", invocation: "consumed", missedProbes: 1, ...dispatched(s) },
    effects: [{ type: "schedule_probe", stepKey: s.stepKey, at: later(e.at, reconcileBackoffMs(0)) }],
  }),
  "observed.probe_absent_nonauth_or_unavailable.reconciling": (s, e) => ({
    state: { tag: "reconciling", invocation: "consumed", missedProbes: 1, ...dispatched(s) },
    effects: [{ type: "schedule_probe", stepKey: s.stepKey, at: later(e.at, reconcileBackoffMs(0)) }],
  }),
  "proposed.found_after_release.needs_owner": foundLate,
  "denied.found_after_release.needs_owner": foundLate,
  "needs_owner.owner_adopt.verified": (s, e) => ({
    state: { tag: "verified", how: "owner_adopted", decisionRef: e.decisionRef, ...core(s) },
    effects: [{ type: "record_completion", stepKey: s.stepKey, how: "owner_adopted" }],
  }),
  // A retry still passes the final check.
  // Fails closed: no retry without a new authorization. A reservation of an unresolved attempt is not
  // released, because that attempt may still have taken effect; the request says what the last one holds.
  "needs_owner.owner_retry.proposed": (s) => ({
    state: { tag: "proposed", ...core(s) },
    effects: [{ type: "request_authorization", stepKey: s.stepKey, prior: s.invocation }],
  }),
  "needs_owner.owner_abandon.abandoned": (s, e) => {
    const proved = !e.handled && e.absenceProved && s.invocation === "reserved";
    return {
      state: {
        tag: "abandoned",
        decisionRef: e.decisionRef,
        ...core(s),
        cause: proved ? "absent_past_budget" : s.cause,
        invocation: proved ? "released" : s.invocation,
        applied: proved ? "not_applied" : s.applied,
        // Something was found, so an earlier proof of its absence no longer counts, and the use may have been spent.
        ...(e.handled && {
          handled: e.handled,
          applied: "unknown",
          invocation: s.invocation === "reserved" ? "consumed" : s.invocation,
        }),
      },
      effects: proved ? [{ type: "release_authority", stepKey: s.stepKey }] : none,
    };
  },
};

/** The effect_step machine. An event the state does not accept is `invalid_transition`. */
export const stepTransition = machine(effectStepStep, guards, build);
