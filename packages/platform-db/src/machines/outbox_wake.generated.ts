// generated from machines/outbox_wake.machine.json by `sim gen`; do not edit

export const OUTBOX_WAKE_STATES = [
  "pending",
  "published",
  "dead",
] as const;
export const OUTBOX_WAKE_FINAL = [
  "published",
  "dead",
] as const;
export const OUTBOX_WAKE_EVENTS = [
  "relay_published",
  "stale",
  "publication_rejected",
  "retry_exhausted",
] as const;
export const OUTBOX_WAKE_GUARDS = [] as const;

export type OutboxWakeTag = (typeof OUTBOX_WAKE_STATES)[number];
export type OutboxWakeEventType = (typeof OUTBOX_WAKE_EVENTS)[number];
export type OutboxWakeGuard = (typeof OUTBOX_WAKE_GUARDS)[number];
export type OutboxWakeTransitionId =
  | "pending.relay_published.published"
  | "pending.stale.pending"
  | "pending.publication_rejected.dead"
  | "pending.retry_exhausted.dead";

export const OUTBOX_WAKE_INITIAL = "pending" satisfies OutboxWakeTag;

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
export function outboxWakeStep(
  tag: OutboxWakeTag,
  type: OutboxWakeEventType,
  _guard: (g: OutboxWakeGuard) => boolean,
): { id: OutboxWakeTransitionId; to: OutboxWakeTag } | null {
  switch (tag) {
    case "pending":
      if (type === "relay_published") {
        return { id: "pending.relay_published.published", to: "published" };
      }
      if (type === "stale") {
        return { id: "pending.stale.pending", to: "pending" };
      }
      if (type === "publication_rejected") {
        return { id: "pending.publication_rejected.dead", to: "dead" };
      }
      if (type === "retry_exhausted") {
        return { id: "pending.retry_exhausted.dead", to: "dead" };
      }
      return null;
    default:
      return null;
  }
}
