// generated from machines/promotion.machine.json by `sim gen`; do not edit

export const PROMOTION_STATES = [
  "proposed",
  "verifying",
  "rejected",
  "canary",
  "awaiting_approval",
  "halted",
  "stable",
  "draining",
  "retired",
  "rolled_back",
  "needs_owner",
  "revoked",
] as const;
export const PROMOTION_FINAL = [
  "rejected",
  "retired",
  "rolled_back",
  "revoked",
] as const;
export const PROMOTION_EVENTS = [
  "accept_proposal",
  "required_check_fails",
  "ship_and_trial_authorized",
  "canary_skipped",
  "exposure_sufficient",
  "regression_or_withdrawal",
  "deploy_authorized_verified",
  "denied",
  "evidence_invalidated",
  "superseded",
  "retirement_checks_pass",
  "incident",
  "restore_verified",
  "restore_unsafe_or_uncertain",
  "recovery_verified",
  "unsafe_component",
  "restored",
  "containment",
] as const;
export const PROMOTION_GUARDS = [] as const;

export type PromotionTag = (typeof PROMOTION_STATES)[number];
export type PromotionEventType = (typeof PROMOTION_EVENTS)[number];
export type PromotionGuard = (typeof PROMOTION_GUARDS)[number];
export type PromotionTransitionId =
  | "proposed.accept_proposal.verifying"
  | "verifying.required_check_fails.rejected"
  | "verifying.ship_and_trial_authorized.canary"
  | "verifying.canary_skipped.awaiting_approval"
  | "canary.exposure_sufficient.awaiting_approval"
  | "canary.regression_or_withdrawal.halted"
  | "awaiting_approval.deploy_authorized_verified.stable"
  | "awaiting_approval.denied.rejected"
  | "awaiting_approval.evidence_invalidated.halted"
  | "stable.superseded.draining"
  | "draining.retirement_checks_pass.retired"
  | "stable.incident.halted"
  | "halted.restore_verified.rolled_back"
  | "halted.restore_unsafe_or_uncertain.needs_owner"
  | "needs_owner.recovery_verified.rolled_back"
  | "verifying.unsafe_component.revoked"
  | "canary.unsafe_component.revoked"
  | "awaiting_approval.unsafe_component.revoked"
  | "stable.unsafe_component.revoked"
  | "draining.unsafe_component.revoked"
  | "draining.restored.stable"
  | "verifying.containment.halted"
  | "awaiting_approval.containment.halted"
  | "draining.containment.halted"
  | "halted.unsafe_component.revoked"
  | "needs_owner.unsafe_component.revoked";

export const PROMOTION_INITIAL = "proposed" satisfies PromotionTag;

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
export function promotionStep(
  tag: PromotionTag,
  type: PromotionEventType,
  _guard: (g: PromotionGuard) => boolean,
): { id: PromotionTransitionId; to: PromotionTag } | null {
  switch (tag) {
    case "proposed":
      if (type === "accept_proposal") {
        return { id: "proposed.accept_proposal.verifying", to: "verifying" };
      }
      return null;
    case "verifying":
      if (type === "required_check_fails") {
        return { id: "verifying.required_check_fails.rejected", to: "rejected" };
      }
      if (type === "ship_and_trial_authorized") {
        return { id: "verifying.ship_and_trial_authorized.canary", to: "canary" };
      }
      if (type === "canary_skipped") {
        return { id: "verifying.canary_skipped.awaiting_approval", to: "awaiting_approval" };
      }
      if (type === "unsafe_component") {
        return { id: "verifying.unsafe_component.revoked", to: "revoked" };
      }
      if (type === "containment") {
        return { id: "verifying.containment.halted", to: "halted" };
      }
      return null;
    case "canary":
      if (type === "exposure_sufficient") {
        return { id: "canary.exposure_sufficient.awaiting_approval", to: "awaiting_approval" };
      }
      if (type === "regression_or_withdrawal") {
        return { id: "canary.regression_or_withdrawal.halted", to: "halted" };
      }
      if (type === "unsafe_component") {
        return { id: "canary.unsafe_component.revoked", to: "revoked" };
      }
      return null;
    case "awaiting_approval":
      if (type === "deploy_authorized_verified") {
        return { id: "awaiting_approval.deploy_authorized_verified.stable", to: "stable" };
      }
      if (type === "denied") {
        return { id: "awaiting_approval.denied.rejected", to: "rejected" };
      }
      if (type === "evidence_invalidated") {
        return { id: "awaiting_approval.evidence_invalidated.halted", to: "halted" };
      }
      if (type === "unsafe_component") {
        return { id: "awaiting_approval.unsafe_component.revoked", to: "revoked" };
      }
      if (type === "containment") {
        return { id: "awaiting_approval.containment.halted", to: "halted" };
      }
      return null;
    case "stable":
      if (type === "superseded") {
        return { id: "stable.superseded.draining", to: "draining" };
      }
      if (type === "incident") {
        return { id: "stable.incident.halted", to: "halted" };
      }
      if (type === "unsafe_component") {
        return { id: "stable.unsafe_component.revoked", to: "revoked" };
      }
      return null;
    case "draining":
      if (type === "retirement_checks_pass") {
        return { id: "draining.retirement_checks_pass.retired", to: "retired" };
      }
      if (type === "unsafe_component") {
        return { id: "draining.unsafe_component.revoked", to: "revoked" };
      }
      if (type === "restored") {
        return { id: "draining.restored.stable", to: "stable" };
      }
      if (type === "containment") {
        return { id: "draining.containment.halted", to: "halted" };
      }
      return null;
    case "halted":
      if (type === "restore_verified") {
        return { id: "halted.restore_verified.rolled_back", to: "rolled_back" };
      }
      if (type === "restore_unsafe_or_uncertain") {
        return { id: "halted.restore_unsafe_or_uncertain.needs_owner", to: "needs_owner" };
      }
      if (type === "unsafe_component") {
        return { id: "halted.unsafe_component.revoked", to: "revoked" };
      }
      return null;
    case "needs_owner":
      if (type === "recovery_verified") {
        return { id: "needs_owner.recovery_verified.rolled_back", to: "rolled_back" };
      }
      if (type === "unsafe_component") {
        return { id: "needs_owner.unsafe_component.revoked", to: "revoked" };
      }
      return null;
    default:
      return null;
  }
}
