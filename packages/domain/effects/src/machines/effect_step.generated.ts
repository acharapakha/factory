// generated from machines/effect_step.machine.json by `sim gen`; do not edit

export const EFFECT_STEP_STATES = [
  "proposed",
  "authorized",
  "denied",
  "dispatching",
  "observed",
  "needs_owner",
  "uncertain",
  "reconciling",
  "verified",
  "abandoned",
] as const;
export const EFFECT_STEP_FINAL = [
  "verified",
  "abandoned",
] as const;
export const EFFECT_STEP_EVENTS = [
  "final_check_allowed",
  "final_check_reassessment_required",
  "final_check_denied",
  "dispatch_started",
  "call_succeeded",
  "call_failed_definitely",
  "call_never_left",
  "call_ambiguous",
  "reconcile_started",
  "round_reconcile",
  "round_absence_proved",
  "queued_merge_verified",
  "probe_present_matching",
  "probe_absent_authoritative",
  "probe_absent_nonauth_or_unavailable",
  "probe_present_conflicting",
  "owner_adopt",
  "owner_retry",
  "owner_abandon",
  "authorization_denied",
  "final_check_condition_unmet",
  "dispatch_ended_without_effect",
  "found_after_release",
] as const;
export const EFFECT_STEP_GUARDS = [
  "within_retry_budget",
  "invocation_unsettled",
  "absence_already_proved",
  "within_both_budgets",
  "within_reconcile_budget",
] as const;

export type EffectStepTag = (typeof EFFECT_STEP_STATES)[number];
export type EffectStepEventType = (typeof EFFECT_STEP_EVENTS)[number];
export type EffectStepGuard = (typeof EFFECT_STEP_GUARDS)[number];
export type EffectStepTransitionId =
  | "proposed.final_check_allowed.authorized"
  | "proposed.final_check_reassessment_required.proposed"
  | "proposed.final_check_denied.denied"
  | "authorized.dispatch_started.dispatching"
  | "dispatching.call_succeeded.observed"
  | "dispatching.call_never_left.proposed"
  | "dispatching.call_failed_definitely.proposed"
  | "dispatching.call_failed_definitely.needs_owner"
  | "dispatching.call_ambiguous.uncertain"
  | "uncertain.reconcile_started.reconciling"
  | "needs_owner.round_reconcile.reconciling"
  | "reconciling.round_absence_proved.proposed"
  | "reconciling.round_absence_proved.abandoned"
  | "needs_owner.round_absence_proved.abandoned"
  | "reconciling.probe_present_matching.verified"
  | "observed.probe_present_matching.verified"
  | "proposed.queued_merge_verified.verified"
  | "needs_owner.queued_merge_verified.verified"
  | "denied.queued_merge_verified.verified"
  | "reconciling.probe_absent_authoritative.proposed"
  | "reconciling.probe_absent_authoritative.needs_owner"
  | "reconciling.probe_absent_nonauth_or_unavailable.reconciling"
  | "reconciling.probe_absent_nonauth_or_unavailable.needs_owner"
  | "reconciling.probe_present_conflicting.needs_owner"
  | "observed.probe_present_conflicting.needs_owner"
  | "needs_owner.owner_adopt.verified"
  | "needs_owner.owner_retry.proposed"
  | "needs_owner.owner_abandon.abandoned"
  | "proposed.authorization_denied.denied"
  | "observed.probe_absent_authoritative.reconciling"
  | "observed.probe_absent_nonauth_or_unavailable.reconciling"
  | "proposed.final_check_condition_unmet.denied"
  | "authorized.dispatch_ended_without_effect.proposed"
  | "proposed.found_after_release.needs_owner"
  | "denied.found_after_release.needs_owner";

export const EFFECT_STEP_INITIAL = "proposed" satisfies EffectStepTag;

/** The state a transition id leaves. */
export type FromOf<Id> = Id extends `${infer F}.${string}.${string}` ? F : never;
/** The event a transition id fires on. */
export type EventOf<Id> = Id extends `${string}.${infer E}.${string}` ? E : never;
/** The state a transition id enters. */
export type ToOf<Id> = Id extends `${string}.${string}.${infer T}.when_${string}`
  ? T
  : Id extends `${string}.${string}.${infer T}`
    ? T
    : never;

/**
 * The transition that fires for `type` in state `tag`, or null when the state does not accept it.
 * Transitions are tried in file order; the first whose guard is true fires; an unguarded one always fires.
 */
export function effectStepStep(
  tag: EffectStepTag,
  type: EffectStepEventType,
  guard: (g: EffectStepGuard) => boolean,
): { id: EffectStepTransitionId; to: EffectStepTag } | null {
  switch (tag) {
    case "proposed":
      if (type === "final_check_allowed") {
        return { id: "proposed.final_check_allowed.authorized", to: "authorized" };
      }
      if (type === "final_check_reassessment_required") {
        return { id: "proposed.final_check_reassessment_required.proposed", to: "proposed" };
      }
      if (type === "final_check_denied") {
        return { id: "proposed.final_check_denied.denied", to: "denied" };
      }
      if (type === "queued_merge_verified") {
        return { id: "proposed.queued_merge_verified.verified", to: "verified" };
      }
      if (type === "authorization_denied") {
        return { id: "proposed.authorization_denied.denied", to: "denied" };
      }
      if (type === "final_check_condition_unmet") {
        return { id: "proposed.final_check_condition_unmet.denied", to: "denied" };
      }
      if (type === "found_after_release") {
        return { id: "proposed.found_after_release.needs_owner", to: "needs_owner" };
      }
      return null;
    case "authorized":
      if (type === "dispatch_started") {
        return { id: "authorized.dispatch_started.dispatching", to: "dispatching" };
      }
      if (type === "dispatch_ended_without_effect") {
        return { id: "authorized.dispatch_ended_without_effect.proposed", to: "proposed" };
      }
      return null;
    case "dispatching":
      if (type === "call_succeeded") {
        return { id: "dispatching.call_succeeded.observed", to: "observed" };
      }
      if (type === "call_never_left") {
        return { id: "dispatching.call_never_left.proposed", to: "proposed" };
      }
      if (type === "call_failed_definitely") {
        if (guard("within_retry_budget")) return { id: "dispatching.call_failed_definitely.proposed", to: "proposed" };
        return { id: "dispatching.call_failed_definitely.needs_owner", to: "needs_owner" };
      }
      if (type === "call_ambiguous") {
        return { id: "dispatching.call_ambiguous.uncertain", to: "uncertain" };
      }
      return null;
    case "uncertain":
      if (type === "reconcile_started") {
        return { id: "uncertain.reconcile_started.reconciling", to: "reconciling" };
      }
      return null;
    case "needs_owner":
      if (type === "round_reconcile") {
        if (guard("invocation_unsettled")) return { id: "needs_owner.round_reconcile.reconciling", to: "reconciling" };
        return null;
      }
      if (type === "round_absence_proved") {
        if (guard("absence_already_proved")) return { id: "needs_owner.round_absence_proved.abandoned", to: "abandoned" };
        return null;
      }
      if (type === "queued_merge_verified") {
        if (guard("absence_already_proved")) return { id: "needs_owner.queued_merge_verified.verified", to: "verified" };
        return null;
      }
      if (type === "owner_adopt") {
        return { id: "needs_owner.owner_adopt.verified", to: "verified" };
      }
      if (type === "owner_retry") {
        return { id: "needs_owner.owner_retry.proposed", to: "proposed" };
      }
      if (type === "owner_abandon") {
        return { id: "needs_owner.owner_abandon.abandoned", to: "abandoned" };
      }
      return null;
    case "reconciling":
      if (type === "round_absence_proved") {
        if (guard("within_retry_budget")) return { id: "reconciling.round_absence_proved.proposed", to: "proposed" };
        return { id: "reconciling.round_absence_proved.abandoned", to: "abandoned" };
      }
      if (type === "probe_present_matching") {
        return { id: "reconciling.probe_present_matching.verified", to: "verified" };
      }
      if (type === "probe_absent_authoritative") {
        if (guard("within_both_budgets")) return { id: "reconciling.probe_absent_authoritative.proposed", to: "proposed" };
        return { id: "reconciling.probe_absent_authoritative.needs_owner", to: "needs_owner" };
      }
      if (type === "probe_absent_nonauth_or_unavailable") {
        if (guard("within_reconcile_budget")) return { id: "reconciling.probe_absent_nonauth_or_unavailable.reconciling", to: "reconciling" };
        return { id: "reconciling.probe_absent_nonauth_or_unavailable.needs_owner", to: "needs_owner" };
      }
      if (type === "probe_present_conflicting") {
        return { id: "reconciling.probe_present_conflicting.needs_owner", to: "needs_owner" };
      }
      return null;
    case "observed":
      if (type === "probe_present_matching") {
        return { id: "observed.probe_present_matching.verified", to: "verified" };
      }
      if (type === "probe_present_conflicting") {
        return { id: "observed.probe_present_conflicting.needs_owner", to: "needs_owner" };
      }
      if (type === "probe_absent_authoritative") {
        return { id: "observed.probe_absent_authoritative.reconciling", to: "reconciling" };
      }
      if (type === "probe_absent_nonauth_or_unavailable") {
        return { id: "observed.probe_absent_nonauth_or_unavailable.reconciling", to: "reconciling" };
      }
      return null;
    case "denied":
      if (type === "queued_merge_verified") {
        if (guard("absence_already_proved")) return { id: "denied.queued_merge_verified.verified", to: "verified" };
        return null;
      }
      if (type === "found_after_release") {
        return { id: "denied.found_after_release.needs_owner", to: "needs_owner" };
      }
      return null;
    default:
      return null;
  }
}
