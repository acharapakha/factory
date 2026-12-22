// generated from machines/binding_removal.machine.json by `sim gen`; do not edit

export const BINDING_REMOVAL_STATES = [
  "active",
  "draining",
  "stopping",
  "updated",
] as const;
export const BINDING_REMOVAL_FINAL = [
  "updated",
] as const;
export const BINDING_REMOVAL_EVENTS = [
  "removal_committed",
  "all_runs_terminal",
  "all_fenced_and_asks_redirected",
  "stop_now_requested",
] as const;
export const BINDING_REMOVAL_GUARDS = [
  "chain_nonempty_and_drain",
  "chain_nonempty_and_stop_now",
] as const;

export type BindingRemovalTag = (typeof BINDING_REMOVAL_STATES)[number];
export type BindingRemovalEventType = (typeof BINDING_REMOVAL_EVENTS)[number];
export type BindingRemovalGuard = (typeof BINDING_REMOVAL_GUARDS)[number];
export type BindingRemovalTransitionId =
  | "active.removal_committed.draining"
  | "active.removal_committed.stopping"
  | "draining.all_runs_terminal.updated"
  | "stopping.all_fenced_and_asks_redirected.updated"
  | "draining.stop_now_requested.stopping";

export const BINDING_REMOVAL_INITIAL = "active" satisfies BindingRemovalTag;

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
export function bindingRemovalStep(
  tag: BindingRemovalTag,
  type: BindingRemovalEventType,
  guard: (g: BindingRemovalGuard) => boolean,
): { id: BindingRemovalTransitionId; to: BindingRemovalTag } | null {
  switch (tag) {
    case "active":
      if (type === "removal_committed") {
        if (guard("chain_nonempty_and_drain")) return { id: "active.removal_committed.draining", to: "draining" };
        if (guard("chain_nonempty_and_stop_now")) return { id: "active.removal_committed.stopping", to: "stopping" };
        return null;
      }
      return null;
    case "draining":
      if (type === "all_runs_terminal") {
        return { id: "draining.all_runs_terminal.updated", to: "updated" };
      }
      if (type === "stop_now_requested") {
        return { id: "draining.stop_now_requested.stopping", to: "stopping" };
      }
      return null;
    case "stopping":
      if (type === "all_fenced_and_asks_redirected") {
        return { id: "stopping.all_fenced_and_asks_redirected.updated", to: "updated" };
      }
      return null;
    default:
      return null;
  }
}
