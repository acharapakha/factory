// generated from machines/authorization.machine.json by `sim gen`; do not edit

export const AUTHORIZATION_STATES = [
  "received",
  "rejected",
  "identified",
  "denied",
  "evaluated",
  "allowed",
  "det_checking",
  "approval_pending",
  "rechecking",
  "authorized",
  "consumed",
] as const;
export const AUTHORIZATION_FINAL = [
  "denied",
  "rejected",
  "consumed",
] as const;
export const AUTHORIZATION_EVENTS = [
  "request",
  "evaluate",
  "decide",
  "checks_pass",
  "checks_fail_reviewable",
  "checks_fail_final",
  "approved",
  "approval_denied",
  "approval_expired",
  "approval_voided",
  "dispatch_requested",
  "final_check_allowed",
  "final_check_reassessment_required",
  "final_check_denied",
  "dispatch_ended_without_effect",
  "effect_observed",
  "final_check_condition_unmet",
] as const;
export const AUTHORIZATION_GUARDS = [
  "identity_invalid_or_superseded",
  "hard_deny_or_acl_deny",
  "no_approval_needed",
  "deterministic_eligible",
  "floor_no_approver",
  "approval_needed",
  "digest_unchanged",
  "fresh_dispatch",
] as const;

export type AuthorizationTag = (typeof AUTHORIZATION_STATES)[number];
export type AuthorizationEventType = (typeof AUTHORIZATION_EVENTS)[number];
export type AuthorizationGuard = (typeof AUTHORIZATION_GUARDS)[number];
export type AuthorizationTransitionId =
  | "received.request.rejected"
  | "received.request.identified"
  | "identified.evaluate.denied"
  | "identified.evaluate.evaluated"
  | "evaluated.decide.allowed"
  | "evaluated.decide.det_checking"
  | "evaluated.decide.denied.when_floor_no_approver"
  | "evaluated.decide.approval_pending"
  | "evaluated.decide.denied"
  | "det_checking.checks_pass.allowed"
  | "det_checking.checks_fail_reviewable.approval_pending"
  | "det_checking.checks_fail_final.denied"
  | "approval_pending.approved.allowed"
  | "approval_pending.approval_denied.denied"
  | "approval_pending.approval_expired.denied"
  | "approval_pending.approval_voided.denied"
  | "allowed.dispatch_requested.rechecking"
  | "allowed.dispatch_requested.denied"
  | "rechecking.final_check_allowed.authorized"
  | "rechecking.final_check_reassessment_required.evaluated"
  | "rechecking.final_check_denied.denied"
  | "authorized.dispatch_ended_without_effect.allowed"
  | "approval_pending.approved.denied"
  | "authorized.effect_observed.consumed"
  | "rechecking.final_check_condition_unmet.denied";

export const AUTHORIZATION_INITIAL = "received" satisfies AuthorizationTag;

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
export function authorizationStep(
  tag: AuthorizationTag,
  type: AuthorizationEventType,
  guard: (g: AuthorizationGuard) => boolean,
): { id: AuthorizationTransitionId; to: AuthorizationTag } | null {
  switch (tag) {
    case "received":
      if (type === "request") {
        if (guard("identity_invalid_or_superseded")) return { id: "received.request.rejected", to: "rejected" };
        return { id: "received.request.identified", to: "identified" };
      }
      return null;
    case "identified":
      if (type === "evaluate") {
        if (guard("hard_deny_or_acl_deny")) return { id: "identified.evaluate.denied", to: "denied" };
        return { id: "identified.evaluate.evaluated", to: "evaluated" };
      }
      return null;
    case "evaluated":
      if (type === "decide") {
        if (guard("no_approval_needed")) return { id: "evaluated.decide.allowed", to: "allowed" };
        if (guard("deterministic_eligible")) return { id: "evaluated.decide.det_checking", to: "det_checking" };
        if (guard("floor_no_approver")) return { id: "evaluated.decide.denied.when_floor_no_approver", to: "denied" };
        if (guard("approval_needed")) return { id: "evaluated.decide.approval_pending", to: "approval_pending" };
        return { id: "evaluated.decide.denied", to: "denied" };
      }
      return null;
    case "det_checking":
      if (type === "checks_pass") {
        return { id: "det_checking.checks_pass.allowed", to: "allowed" };
      }
      if (type === "checks_fail_reviewable") {
        return { id: "det_checking.checks_fail_reviewable.approval_pending", to: "approval_pending" };
      }
      if (type === "checks_fail_final") {
        return { id: "det_checking.checks_fail_final.denied", to: "denied" };
      }
      return null;
    case "approval_pending":
      if (type === "approved") {
        if (guard("digest_unchanged")) return { id: "approval_pending.approved.allowed", to: "allowed" };
        return { id: "approval_pending.approved.denied", to: "denied" };
      }
      if (type === "approval_denied") {
        return { id: "approval_pending.approval_denied.denied", to: "denied" };
      }
      if (type === "approval_expired") {
        return { id: "approval_pending.approval_expired.denied", to: "denied" };
      }
      if (type === "approval_voided") {
        return { id: "approval_pending.approval_voided.denied", to: "denied" };
      }
      return null;
    case "allowed":
      if (type === "dispatch_requested") {
        if (guard("fresh_dispatch")) return { id: "allowed.dispatch_requested.rechecking", to: "rechecking" };
        return { id: "allowed.dispatch_requested.denied", to: "denied" };
      }
      return null;
    case "rechecking":
      if (type === "final_check_allowed") {
        return { id: "rechecking.final_check_allowed.authorized", to: "authorized" };
      }
      if (type === "final_check_reassessment_required") {
        return { id: "rechecking.final_check_reassessment_required.evaluated", to: "evaluated" };
      }
      if (type === "final_check_denied") {
        return { id: "rechecking.final_check_denied.denied", to: "denied" };
      }
      if (type === "final_check_condition_unmet") {
        return { id: "rechecking.final_check_condition_unmet.denied", to: "denied" };
      }
      return null;
    case "authorized":
      if (type === "dispatch_ended_without_effect") {
        return { id: "authorized.dispatch_ended_without_effect.allowed", to: "allowed" };
      }
      if (type === "effect_observed") {
        return { id: "authorized.effect_observed.consumed", to: "consumed" };
      }
      return null;
    default:
      return null;
  }
}
