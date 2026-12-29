// generated from machines/effect_operation.machine.json by `sim gen`; do not edit

export const EFFECT_OPERATION_STATES = [
  "planned",
  "in_progress",
  "complete",
  "refused",
  "needs_owner",
  "compensating",
  "compensated",
  "superseded_by_route",
  "abandoned",
] as const;
export const EFFECT_OPERATION_FINAL = [
  "complete",
  "refused",
  "compensated",
  "superseded_by_route",
  "abandoned",
] as const;
export const EFFECT_OPERATION_EVENTS = [
  "dispatch_started",
  "all_steps_verified",
  "step_denied",
  "step_needs_owner",
  "reconciliation_resumed",
  "owner_resolved",
  "compensate_started",
  "compensation_verified",
  "item_cancelled",
  "step_condition_unmet",
] as const;
export const EFFECT_OPERATION_GUARDS = [
  "nothing_applied",
  "waiting_for_step",
  "owner_resumes",
  "owner_abandons",
] as const;

export type EffectOperationTag = (typeof EFFECT_OPERATION_STATES)[number];
export type EffectOperationEventType = (typeof EFFECT_OPERATION_EVENTS)[number];
export type EffectOperationGuard = (typeof EFFECT_OPERATION_GUARDS)[number];
export type EffectOperationTransitionId =
  | "planned.dispatch_started.in_progress"
  | "in_progress.all_steps_verified.complete"
  | "in_progress.step_denied.refused"
  | "in_progress.step_denied.needs_owner"
  | "in_progress.step_needs_owner.needs_owner"
  | "needs_owner.reconciliation_resumed.in_progress"
  | "needs_owner.owner_resolved.in_progress"
  | "needs_owner.compensate_started.compensating"
  | "compensating.compensation_verified.compensated"
  | "planned.step_denied.refused"
  | "planned.item_cancelled.refused"
  | "in_progress.item_cancelled.refused"
  | "in_progress.item_cancelled.needs_owner"
  | "in_progress.step_condition_unmet.superseded_by_route"
  | "needs_owner.owner_resolved.abandoned"
  | "planned.step_condition_unmet.superseded_by_route"
  | "needs_owner.item_cancelled.needs_owner"
  | "compensating.item_cancelled.compensating";

export const EFFECT_OPERATION_INITIAL = "planned" satisfies EffectOperationTag;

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
export function effectOperationStep(
  tag: EffectOperationTag,
  type: EffectOperationEventType,
  guard: (g: EffectOperationGuard) => boolean,
): { id: EffectOperationTransitionId; to: EffectOperationTag } | null {
  switch (tag) {
    case "planned":
      if (type === "dispatch_started") {
        return { id: "planned.dispatch_started.in_progress", to: "in_progress" };
      }
      if (type === "step_denied") {
        return { id: "planned.step_denied.refused", to: "refused" };
      }
      if (type === "item_cancelled") {
        return { id: "planned.item_cancelled.refused", to: "refused" };
      }
      if (type === "step_condition_unmet") {
        return { id: "planned.step_condition_unmet.superseded_by_route", to: "superseded_by_route" };
      }
      return null;
    case "in_progress":
      if (type === "all_steps_verified") {
        return { id: "in_progress.all_steps_verified.complete", to: "complete" };
      }
      if (type === "step_denied") {
        if (guard("nothing_applied")) return { id: "in_progress.step_denied.refused", to: "refused" };
        return { id: "in_progress.step_denied.needs_owner", to: "needs_owner" };
      }
      if (type === "step_needs_owner") {
        return { id: "in_progress.step_needs_owner.needs_owner", to: "needs_owner" };
      }
      if (type === "item_cancelled") {
        if (guard("nothing_applied")) return { id: "in_progress.item_cancelled.refused", to: "refused" };
        return { id: "in_progress.item_cancelled.needs_owner", to: "needs_owner" };
      }
      if (type === "step_condition_unmet") {
        return { id: "in_progress.step_condition_unmet.superseded_by_route", to: "superseded_by_route" };
      }
      return null;
    case "needs_owner":
      if (type === "reconciliation_resumed") {
        if (guard("waiting_for_step")) return { id: "needs_owner.reconciliation_resumed.in_progress", to: "in_progress" };
        return null;
      }
      if (type === "owner_resolved") {
        if (guard("owner_resumes")) return { id: "needs_owner.owner_resolved.in_progress", to: "in_progress" };
        if (guard("owner_abandons")) return { id: "needs_owner.owner_resolved.abandoned", to: "abandoned" };
        return null;
      }
      if (type === "compensate_started") {
        return { id: "needs_owner.compensate_started.compensating", to: "compensating" };
      }
      if (type === "item_cancelled") {
        return { id: "needs_owner.item_cancelled.needs_owner", to: "needs_owner" };
      }
      return null;
    case "compensating":
      if (type === "compensation_verified") {
        return { id: "compensating.compensation_verified.compensated", to: "compensated" };
      }
      if (type === "item_cancelled") {
        return { id: "compensating.item_cancelled.compensating", to: "compensating" };
      }
      return null;
    default:
      return null;
  }
}
