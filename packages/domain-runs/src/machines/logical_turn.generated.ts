// generated from machines/logical_turn.machine.json by `sim gen`; do not edit

export const LOGICAL_TURN_STATES = [
  "reserved",
  "committed",
  "abandoned",
] as const;
export const LOGICAL_TURN_FINAL = [
  "committed",
  "abandoned",
] as const;
export const LOGICAL_TURN_EVENTS = [
  "commit",
  "adopt_native_resume",
  "adopt_completed_journal",
  "transfer_to_successor_native",
  "fresh_rehydration",
  "failover_fresh_session",
  "stop_or_cancel",
  "nothing_presented",
] as const;
export const LOGICAL_TURN_GUARDS = [
  "fence_current_and_digest_new",
  "new_attempt_of_run",
  "different_run",
] as const;

export type LogicalTurnTag = (typeof LOGICAL_TURN_STATES)[number];
export type LogicalTurnEventType = (typeof LOGICAL_TURN_EVENTS)[number];
export type LogicalTurnGuard = (typeof LOGICAL_TURN_GUARDS)[number];
export type LogicalTurnTransitionId =
  | "reserved.commit.committed"
  | "reserved.commit.reserved"
  | "reserved.adopt_native_resume.reserved"
  | "reserved.adopt_completed_journal.reserved"
  | "reserved.transfer_to_successor_native.reserved"
  | "reserved.fresh_rehydration.abandoned"
  | "reserved.failover_fresh_session.abandoned"
  | "reserved.stop_or_cancel.abandoned"
  | "reserved.nothing_presented.abandoned";

export const LOGICAL_TURN_INITIAL = "reserved" satisfies LogicalTurnTag;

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
export function logicalTurnStep(
  tag: LogicalTurnTag,
  type: LogicalTurnEventType,
  guard: (g: LogicalTurnGuard) => boolean,
): { id: LogicalTurnTransitionId; to: LogicalTurnTag } | null {
  switch (tag) {
    case "reserved":
      if (type === "commit") {
        if (guard("fence_current_and_digest_new")) return { id: "reserved.commit.committed", to: "committed" };
        return { id: "reserved.commit.reserved", to: "reserved" };
      }
      if (type === "adopt_native_resume") {
        if (guard("new_attempt_of_run")) return { id: "reserved.adopt_native_resume.reserved", to: "reserved" };
        return null;
      }
      if (type === "adopt_completed_journal") {
        if (guard("new_attempt_of_run")) return { id: "reserved.adopt_completed_journal.reserved", to: "reserved" };
        return null;
      }
      if (type === "transfer_to_successor_native") {
        if (guard("different_run")) return { id: "reserved.transfer_to_successor_native.reserved", to: "reserved" };
        return null;
      }
      if (type === "fresh_rehydration") {
        return { id: "reserved.fresh_rehydration.abandoned", to: "abandoned" };
      }
      if (type === "failover_fresh_session") {
        return { id: "reserved.failover_fresh_session.abandoned", to: "abandoned" };
      }
      if (type === "stop_or_cancel") {
        return { id: "reserved.stop_or_cancel.abandoned", to: "abandoned" };
      }
      if (type === "nothing_presented") {
        return { id: "reserved.nothing_presented.abandoned", to: "abandoned" };
      }
      return null;
    default:
      return null;
  }
}
