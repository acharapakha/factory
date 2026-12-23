// generated from machines/outbox_dispatch.machine.json by `sim gen`; do not edit

export const OUTBOX_DISPATCH_STATES = [
  "pending",
  "delivered",
  "dead",
] as const;
export const OUTBOX_DISPATCH_FINAL = [
  "delivered",
  "dead",
] as const;
export const OUTBOX_DISPATCH_EVENTS = [
  "relay_delivered",
  "duplicate_rejected",
  "contract_validation_failed",
  "stale",
  "target_rejected",
  "consumer_declined",
  "retry_exhausted",
] as const;
export const OUTBOX_DISPATCH_GUARDS = [] as const;

export type OutboxDispatchTag = (typeof OUTBOX_DISPATCH_STATES)[number];
export type OutboxDispatchEventType = (typeof OUTBOX_DISPATCH_EVENTS)[number];
export type OutboxDispatchGuard = (typeof OUTBOX_DISPATCH_GUARDS)[number];
export type OutboxDispatchTransitionId =
  | "pending.relay_delivered.delivered"
  | "pending.duplicate_rejected.delivered"
  | "pending.contract_validation_failed.dead"
  | "pending.stale.pending"
  | "pending.target_rejected.dead"
  | "pending.consumer_declined.delivered"
  | "pending.retry_exhausted.dead";

export const OUTBOX_DISPATCH_INITIAL = "pending" satisfies OutboxDispatchTag;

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
export function outboxDispatchStep(
  tag: OutboxDispatchTag,
  type: OutboxDispatchEventType,
  _guard: (g: OutboxDispatchGuard) => boolean,
): { id: OutboxDispatchTransitionId; to: OutboxDispatchTag } | null {
  switch (tag) {
    case "pending":
      if (type === "relay_delivered") {
        return { id: "pending.relay_delivered.delivered", to: "delivered" };
      }
      if (type === "duplicate_rejected") {
        return { id: "pending.duplicate_rejected.delivered", to: "delivered" };
      }
      if (type === "contract_validation_failed") {
        return { id: "pending.contract_validation_failed.dead", to: "dead" };
      }
      if (type === "stale") {
        return { id: "pending.stale.pending", to: "pending" };
      }
      if (type === "target_rejected") {
        return { id: "pending.target_rejected.dead", to: "dead" };
      }
      if (type === "consumer_declined") {
        return { id: "pending.consumer_declined.delivered", to: "delivered" };
      }
      if (type === "retry_exhausted") {
        return { id: "pending.retry_exhausted.dead", to: "dead" };
      }
      return null;
    default:
      return null;
  }
}
