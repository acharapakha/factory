// generated from machines/check_in_trigger.machine.json by `sim gen`; do not edit

export const CHECK_IN_TRIGGER_STATES = [
  "due",
  "collecting",
  "ready",
  "assessed",
  "cancelled",
] as const;
export const CHECK_IN_TRIGGER_FINAL = [
  "assessed",
  "cancelled",
] as const;
export const CHECK_IN_TRIGGER_EVENTS = [
  "offered",
  "no_turn",
  "turn_closed",
  "cutoff",
  "decision_recorded",
  "cancel",
] as const;
export const CHECK_IN_TRIGGER_GUARDS = [
  "eligible_offer",
  "current_trigger",
  "designated_turn",
  "cutoff_reached",
  "recorded_outcome",
] as const;

export type CheckInTriggerTag = (typeof CHECK_IN_TRIGGER_STATES)[number];
export type CheckInTriggerEventType = (typeof CHECK_IN_TRIGGER_EVENTS)[number];
export type CheckInTriggerGuard = (typeof CHECK_IN_TRIGGER_GUARDS)[number];
export type CheckInTriggerTransitionId =
  | "due.offered.collecting"
  | "due.no_turn.ready"
  | "collecting.turn_closed.ready"
  | "collecting.cutoff.ready"
  | "ready.decision_recorded.assessed"
  | "due.cancel.cancelled"
  | "collecting.cancel.cancelled"
  | "ready.cancel.cancelled";

export const CHECK_IN_TRIGGER_INITIAL = "due" satisfies CheckInTriggerTag;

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
export function checkInTriggerStep(
  tag: CheckInTriggerTag,
  type: CheckInTriggerEventType,
  guard: (g: CheckInTriggerGuard) => boolean,
): { id: CheckInTriggerTransitionId; to: CheckInTriggerTag } | null {
  switch (tag) {
    case "due":
      if (type === "offered") {
        if (guard("eligible_offer")) return { id: "due.offered.collecting", to: "collecting" };
        return null;
      }
      if (type === "no_turn") {
        if (guard("current_trigger")) return { id: "due.no_turn.ready", to: "ready" };
        return null;
      }
      if (type === "cancel") {
        if (guard("current_trigger")) return { id: "due.cancel.cancelled", to: "cancelled" };
        return null;
      }
      return null;
    case "collecting":
      if (type === "turn_closed") {
        if (guard("designated_turn")) return { id: "collecting.turn_closed.ready", to: "ready" };
        return null;
      }
      if (type === "cutoff") {
        if (guard("cutoff_reached")) return { id: "collecting.cutoff.ready", to: "ready" };
        return null;
      }
      if (type === "cancel") {
        if (guard("current_trigger")) return { id: "collecting.cancel.cancelled", to: "cancelled" };
        return null;
      }
      return null;
    case "ready":
      if (type === "decision_recorded") {
        if (guard("recorded_outcome")) return { id: "ready.decision_recorded.assessed", to: "assessed" };
        return null;
      }
      if (type === "cancel") {
        if (guard("current_trigger")) return { id: "ready.cancel.cancelled", to: "cancelled" };
        return null;
      }
      return null;
    default:
      return null;
  }
}
