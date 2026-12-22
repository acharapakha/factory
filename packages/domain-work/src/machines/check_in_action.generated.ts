// generated from machines/check_in_action.machine.json by `sim gen`; do not edit

export const CHECK_IN_ACTION_STATES = [
  "pending",
  "awaiting_advice",
  "awaiting_owner",
  "applied",
  "superseded",
] as const;
export const CHECK_IN_ACTION_FINAL = [
  "applied",
  "superseded",
] as const;
export const CHECK_IN_ACTION_EVENTS = [
  "offer_advice",
  "continue",
  "nudge",
  "switch_approach",
  "escalate",
  "stop",
  "owner_continue",
  "owner_pause",
  "cancel",
] as const;
export const CHECK_IN_ACTION_GUARDS = [
  "can_offer_advice",
  "current_trigger",
  "advice_accepted",
  "current_item_status",
  "current_answer",
  "current_pause_answer",
] as const;

export type CheckInActionTag = (typeof CHECK_IN_ACTION_STATES)[number];
export type CheckInActionEventType = (typeof CHECK_IN_ACTION_EVENTS)[number];
export type CheckInActionGuard = (typeof CHECK_IN_ACTION_GUARDS)[number];
export type CheckInActionTransitionId =
  | "pending.offer_advice.awaiting_advice"
  | "pending.continue.applied"
  | "awaiting_advice.nudge.applied"
  | "awaiting_advice.switch_approach.applied"
  | "pending.escalate.awaiting_owner"
  | "awaiting_advice.escalate.awaiting_owner"
  | "pending.stop.applied"
  | "awaiting_owner.owner_continue.applied"
  | "awaiting_owner.owner_pause.applied"
  | "pending.cancel.superseded"
  | "awaiting_advice.cancel.superseded"
  | "awaiting_owner.cancel.superseded";

export const CHECK_IN_ACTION_INITIAL = "pending" satisfies CheckInActionTag;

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
export function checkInActionStep(
  tag: CheckInActionTag,
  type: CheckInActionEventType,
  guard: (g: CheckInActionGuard) => boolean,
): { id: CheckInActionTransitionId; to: CheckInActionTag } | null {
  switch (tag) {
    case "pending":
      if (type === "offer_advice") {
        if (guard("can_offer_advice")) return { id: "pending.offer_advice.awaiting_advice", to: "awaiting_advice" };
        return null;
      }
      if (type === "continue") {
        if (guard("current_trigger")) return { id: "pending.continue.applied", to: "applied" };
        return null;
      }
      if (type === "escalate") {
        if (guard("current_trigger")) return { id: "pending.escalate.awaiting_owner", to: "awaiting_owner" };
        return null;
      }
      if (type === "stop") {
        if (guard("current_item_status")) return { id: "pending.stop.applied", to: "applied" };
        return null;
      }
      if (type === "cancel") {
        if (guard("current_trigger")) return { id: "pending.cancel.superseded", to: "superseded" };
        return null;
      }
      return null;
    case "awaiting_advice":
      if (type === "nudge") {
        if (guard("advice_accepted")) return { id: "awaiting_advice.nudge.applied", to: "applied" };
        return null;
      }
      if (type === "switch_approach") {
        if (guard("advice_accepted")) return { id: "awaiting_advice.switch_approach.applied", to: "applied" };
        return null;
      }
      if (type === "escalate") {
        if (guard("current_trigger")) return { id: "awaiting_advice.escalate.awaiting_owner", to: "awaiting_owner" };
        return null;
      }
      if (type === "cancel") {
        if (guard("current_trigger")) return { id: "awaiting_advice.cancel.superseded", to: "superseded" };
        return null;
      }
      return null;
    case "awaiting_owner":
      if (type === "owner_continue") {
        if (guard("current_answer")) return { id: "awaiting_owner.owner_continue.applied", to: "applied" };
        return null;
      }
      if (type === "owner_pause") {
        if (guard("current_pause_answer")) return { id: "awaiting_owner.owner_pause.applied", to: "applied" };
        return null;
      }
      if (type === "cancel") {
        if (guard("current_trigger")) return { id: "awaiting_owner.cancel.superseded", to: "superseded" };
        return null;
      }
      return null;
    default:
      return null;
  }
}
