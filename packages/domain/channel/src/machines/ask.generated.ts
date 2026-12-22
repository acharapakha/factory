// generated from machines/ask.machine.json by `sim gen`; do not edit

export const ASK_STATES = [
  "open",
  "answered",
  "timed_out",
  "bounced",
  "held",
  "cancelled",
] as const;
export const ASK_FINAL = [
  "answered",
  "timed_out",
  "bounced",
  "cancelled",
] as const;
export const ASK_EVENTS = [
  "answer_committed",
  "ask_deadline_expired",
  "reminder_due",
  "addressee_dead",
  "addressee_dead_or_stopped",
  "successor_started_or_resumed",
  "ask_cancelled",
] as const;
export const ASK_GUARDS = [
  "agent_addressed",
  "bounce",
  "hold",
] as const;

export type AskTag = (typeof ASK_STATES)[number];
export type AskEventType = (typeof ASK_EVENTS)[number];
export type AskGuard = (typeof ASK_GUARDS)[number];
export type AskTransitionId =
  | "open.answer_committed.answered"
  | "open.ask_deadline_expired.timed_out"
  | "open.reminder_due.open"
  | "open.addressee_dead.bounced"
  | "open.addressee_dead_or_stopped.held"
  | "held.successor_started_or_resumed.open"
  | "held.ask_deadline_expired.timed_out"
  | "open.ask_cancelled.cancelled"
  | "held.ask_cancelled.cancelled";

export const ASK_INITIAL = "open" satisfies AskTag;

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
export function askStep(
  tag: AskTag,
  type: AskEventType,
  guard: (g: AskGuard) => boolean,
): { id: AskTransitionId; to: AskTag } | null {
  switch (tag) {
    case "open":
      if (type === "answer_committed") {
        return { id: "open.answer_committed.answered", to: "answered" };
      }
      if (type === "ask_deadline_expired") {
        if (guard("agent_addressed")) return { id: "open.ask_deadline_expired.timed_out", to: "timed_out" };
        return null;
      }
      if (type === "reminder_due") {
        return { id: "open.reminder_due.open", to: "open" };
      }
      if (type === "addressee_dead") {
        if (guard("bounce")) return { id: "open.addressee_dead.bounced", to: "bounced" };
        return null;
      }
      if (type === "addressee_dead_or_stopped") {
        if (guard("hold")) return { id: "open.addressee_dead_or_stopped.held", to: "held" };
        return null;
      }
      if (type === "ask_cancelled") {
        return { id: "open.ask_cancelled.cancelled", to: "cancelled" };
      }
      return null;
    case "held":
      if (type === "successor_started_or_resumed") {
        return { id: "held.successor_started_or_resumed.open", to: "open" };
      }
      if (type === "ask_deadline_expired") {
        return { id: "held.ask_deadline_expired.timed_out", to: "timed_out" };
      }
      if (type === "ask_cancelled") {
        return { id: "held.ask_cancelled.cancelled", to: "cancelled" };
      }
      return null;
    default:
      return null;
  }
}
