// generated from machines/delegation.machine.json by `sim gen`; do not edit

export const DELEGATION_STATES = [
  "writing",
  "admitting",
  "helping",
  "closing",
  "alone",
  "finished",
  "stopping",
  "cancelled",
  "failed",
  "delivered",
] as const;
export const DELEGATION_FINAL = [
  "finished",
  "cancelled",
  "failed",
  "delivered",
] as const;
export const DELEGATION_EVENTS = [
  "request",
  "decide",
  "part_ended",
  "result",
  "stop",
  "drained",
] as const;
export const DELEGATION_GUARDS = [
  "current_writer",
  "allowed",
  "refused",
  "more_parts",
  "last_part",
  "stronger",
  "cancelled",
  "failed",
  "merge_proven",
] as const;

export type DelegationTag = (typeof DELEGATION_STATES)[number];
export type DelegationEventType = (typeof DELEGATION_EVENTS)[number];
export type DelegationGuard = (typeof DELEGATION_GUARDS)[number];
export type DelegationTransitionId =
  | "writing.request.admitting"
  | "closing.request.admitting"
  | "admitting.decide.helping"
  | "admitting.decide.alone"
  | "helping.part_ended.helping"
  | "helping.part_ended.closing"
  | "writing.result.finished"
  | "closing.result.finished"
  | "alone.result.finished"
  | "writing.stop.stopping"
  | "admitting.stop.stopping"
  | "helping.stop.stopping"
  | "closing.stop.stopping"
  | "alone.stop.stopping"
  | "stopping.stop.stopping"
  | "stopping.drained.cancelled"
  | "stopping.drained.failed"
  | "stopping.drained.delivered";

export const DELEGATION_INITIAL = "writing" satisfies DelegationTag;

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
export function delegationStep(
  tag: DelegationTag,
  type: DelegationEventType,
  guard: (g: DelegationGuard) => boolean,
): { id: DelegationTransitionId; to: DelegationTag } | null {
  switch (tag) {
    case "writing":
      if (type === "request") {
        if (guard("current_writer")) return { id: "writing.request.admitting", to: "admitting" };
        return null;
      }
      if (type === "result") {
        if (guard("current_writer")) return { id: "writing.result.finished", to: "finished" };
        return null;
      }
      if (type === "stop") {
        return { id: "writing.stop.stopping", to: "stopping" };
      }
      return null;
    case "closing":
      if (type === "request") {
        if (guard("current_writer")) return { id: "closing.request.admitting", to: "admitting" };
        return null;
      }
      if (type === "result") {
        if (guard("current_writer")) return { id: "closing.result.finished", to: "finished" };
        return null;
      }
      if (type === "stop") {
        return { id: "closing.stop.stopping", to: "stopping" };
      }
      return null;
    case "admitting":
      if (type === "decide") {
        if (guard("allowed")) return { id: "admitting.decide.helping", to: "helping" };
        if (guard("refused")) return { id: "admitting.decide.alone", to: "alone" };
        return null;
      }
      if (type === "stop") {
        return { id: "admitting.stop.stopping", to: "stopping" };
      }
      return null;
    case "helping":
      if (type === "part_ended") {
        if (guard("more_parts")) return { id: "helping.part_ended.helping", to: "helping" };
        if (guard("last_part")) return { id: "helping.part_ended.closing", to: "closing" };
        return null;
      }
      if (type === "stop") {
        return { id: "helping.stop.stopping", to: "stopping" };
      }
      return null;
    case "alone":
      if (type === "result") {
        if (guard("current_writer")) return { id: "alone.result.finished", to: "finished" };
        return null;
      }
      if (type === "stop") {
        return { id: "alone.stop.stopping", to: "stopping" };
      }
      return null;
    case "stopping":
      if (type === "stop") {
        if (guard("stronger")) return { id: "stopping.stop.stopping", to: "stopping" };
        return null;
      }
      if (type === "drained") {
        if (guard("cancelled")) return { id: "stopping.drained.cancelled", to: "cancelled" };
        if (guard("failed")) return { id: "stopping.drained.failed", to: "failed" };
        if (guard("merge_proven")) return { id: "stopping.drained.delivered", to: "delivered" };
        return null;
      }
      return null;
    default:
      return null;
  }
}
