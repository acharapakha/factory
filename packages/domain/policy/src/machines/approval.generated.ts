// generated from machines/approval.machine.json by `sim gen`; do not edit

export const APPROVAL_STATES = [
  "pending",
  "approved",
  "denied",
  "expired",
  "voided",
  "consumed",
] as const;
export const APPROVAL_FINAL = [
  "denied",
  "expired",
  "voided",
  "consumed",
] as const;
export const APPROVAL_EVENTS = [
  "approve",
  "approve_without_owner",
  "deny",
  "ttl_elapsed",
  "digest_changed",
  "policy_tightened",
  "revoked",
  "item_cancelled",
  "step_consumed",
  "target_changed",
] as const;
export const APPROVAL_GUARDS = [
  "eligible_approver_with_step_up",
  "gate_with_no_outstanding_rules",
  "kind_action",
  "scopes_remain",
] as const;

export type ApprovalTag = (typeof APPROVAL_STATES)[number];
export type ApprovalEventType = (typeof APPROVAL_EVENTS)[number];
export type ApprovalGuard = (typeof APPROVAL_GUARDS)[number];
export type ApprovalTransitionId =
  | "pending.approve.approved"
  | "pending.approve_without_owner.approved"
  | "pending.deny.denied"
  | "pending.ttl_elapsed.expired"
  | "pending.digest_changed.voided"
  | "pending.target_changed.voided"
  | "pending.policy_tightened.voided"
  | "pending.revoked.voided"
  | "pending.item_cancelled.voided"
  | "approved.step_consumed.approved"
  | "approved.step_consumed.consumed"
  | "approved.digest_changed.voided"
  | "approved.target_changed.voided"
  | "approved.revoked.voided"
  | "approved.item_cancelled.voided"
  | "approved.policy_tightened.voided";

export const APPROVAL_INITIAL = "pending" satisfies ApprovalTag;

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
export function approvalStep(
  tag: ApprovalTag,
  type: ApprovalEventType,
  guard: (g: ApprovalGuard) => boolean,
): { id: ApprovalTransitionId; to: ApprovalTag } | null {
  switch (tag) {
    case "pending":
      if (type === "approve") {
        if (guard("eligible_approver_with_step_up")) return { id: "pending.approve.approved", to: "approved" };
        return null;
      }
      if (type === "approve_without_owner") {
        if (guard("gate_with_no_outstanding_rules")) return { id: "pending.approve_without_owner.approved", to: "approved" };
        return null;
      }
      if (type === "deny") {
        return { id: "pending.deny.denied", to: "denied" };
      }
      if (type === "ttl_elapsed") {
        if (guard("kind_action")) return { id: "pending.ttl_elapsed.expired", to: "expired" };
        return null;
      }
      if (type === "digest_changed") {
        return { id: "pending.digest_changed.voided", to: "voided" };
      }
      if (type === "target_changed") {
        return { id: "pending.target_changed.voided", to: "voided" };
      }
      if (type === "policy_tightened") {
        return { id: "pending.policy_tightened.voided", to: "voided" };
      }
      if (type === "revoked") {
        return { id: "pending.revoked.voided", to: "voided" };
      }
      if (type === "item_cancelled") {
        return { id: "pending.item_cancelled.voided", to: "voided" };
      }
      return null;
    case "approved":
      if (type === "step_consumed") {
        if (guard("scopes_remain")) return { id: "approved.step_consumed.approved", to: "approved" };
        return { id: "approved.step_consumed.consumed", to: "consumed" };
      }
      if (type === "digest_changed") {
        return { id: "approved.digest_changed.voided", to: "voided" };
      }
      if (type === "target_changed") {
        return { id: "approved.target_changed.voided", to: "voided" };
      }
      if (type === "revoked") {
        return { id: "approved.revoked.voided", to: "voided" };
      }
      if (type === "item_cancelled") {
        return { id: "approved.item_cancelled.voided", to: "voided" };
      }
      if (type === "policy_tightened") {
        return { id: "approved.policy_tightened.voided", to: "voided" };
      }
      return null;
    default:
      return null;
  }
}
