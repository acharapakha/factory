// generated from machines/session_preparation.machine.json by `sim gen`; do not edit

export const SESSION_PREPARATION_STATES = [
  "preparing",
  "materialized",
  "binding_token",
  "ready",
  "running",
  "cleaning",
  "removed",
] as const;
export const SESSION_PREPARATION_FINAL = [
  "removed",
] as const;
export const SESSION_PREPARATION_EVENTS = [
  "materialize",
  "issue",
  "bound",
  "start",
  "finish",
  "cleanup",
  "remove",
] as const;
export const SESSION_PREPARATION_GUARDS = [] as const;

export type SessionPreparationTag = (typeof SESSION_PREPARATION_STATES)[number];
export type SessionPreparationEventType = (typeof SESSION_PREPARATION_EVENTS)[number];
export type SessionPreparationGuard = (typeof SESSION_PREPARATION_GUARDS)[number];
export type SessionPreparationTransitionId =
  | "preparing.materialize.materialized"
  | "materialized.issue.binding_token"
  | "binding_token.bound.ready"
  | "ready.start.running"
  | "running.finish.ready"
  | "preparing.cleanup.cleaning"
  | "materialized.cleanup.cleaning"
  | "binding_token.cleanup.cleaning"
  | "ready.cleanup.cleaning"
  | "running.cleanup.cleaning"
  | "cleaning.remove.removed";

export const SESSION_PREPARATION_INITIAL = "preparing" satisfies SessionPreparationTag;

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
export function sessionPreparationStep(
  tag: SessionPreparationTag,
  type: SessionPreparationEventType,
  _guard: (g: SessionPreparationGuard) => boolean,
): { id: SessionPreparationTransitionId; to: SessionPreparationTag } | null {
  switch (tag) {
    case "preparing":
      if (type === "materialize") {
        return { id: "preparing.materialize.materialized", to: "materialized" };
      }
      if (type === "cleanup") {
        return { id: "preparing.cleanup.cleaning", to: "cleaning" };
      }
      return null;
    case "materialized":
      if (type === "issue") {
        return { id: "materialized.issue.binding_token", to: "binding_token" };
      }
      if (type === "cleanup") {
        return { id: "materialized.cleanup.cleaning", to: "cleaning" };
      }
      return null;
    case "binding_token":
      if (type === "bound") {
        return { id: "binding_token.bound.ready", to: "ready" };
      }
      if (type === "cleanup") {
        return { id: "binding_token.cleanup.cleaning", to: "cleaning" };
      }
      return null;
    case "ready":
      if (type === "start") {
        return { id: "ready.start.running", to: "running" };
      }
      if (type === "cleanup") {
        return { id: "ready.cleanup.cleaning", to: "cleaning" };
      }
      return null;
    case "running":
      if (type === "finish") {
        return { id: "running.finish.ready", to: "ready" };
      }
      if (type === "cleanup") {
        return { id: "running.cleanup.cleaning", to: "cleaning" };
      }
      return null;
    case "cleaning":
      if (type === "remove") {
        return { id: "cleaning.remove.removed", to: "removed" };
      }
      return null;
    default:
      return null;
  }
}
