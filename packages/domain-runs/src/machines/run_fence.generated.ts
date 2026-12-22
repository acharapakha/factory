// generated from machines/run_fence.machine.json by `sim gen`; do not edit

export const RUN_FENCE_STATES = [
  "live",
  "terminal",
] as const;
export const RUN_FENCE_FINAL = [
  "terminal",
] as const;
export const RUN_FENCE_EVENTS = [
  "fence_new_attempt",
  "fence_revoke",
  "fence_stop",
  "successor_created",
] as const;
export const RUN_FENCE_GUARDS = [] as const;

export type RunFenceTag = (typeof RUN_FENCE_STATES)[number];
export type RunFenceEventType = (typeof RUN_FENCE_EVENTS)[number];
export type RunFenceGuard = (typeof RUN_FENCE_GUARDS)[number];
export type RunFenceTransitionId =
  | "live.fence_new_attempt.live"
  | "live.fence_revoke.live"
  | "live.fence_stop.live"
  | "live.successor_created.terminal";

export const RUN_FENCE_INITIAL = "live" satisfies RunFenceTag;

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
export function runFenceStep(
  tag: RunFenceTag,
  type: RunFenceEventType,
  _guard: (g: RunFenceGuard) => boolean,
): { id: RunFenceTransitionId; to: RunFenceTag } | null {
  switch (tag) {
    case "live":
      if (type === "fence_new_attempt") {
        return { id: "live.fence_new_attempt.live", to: "live" };
      }
      if (type === "fence_revoke") {
        return { id: "live.fence_revoke.live", to: "live" };
      }
      if (type === "fence_stop") {
        return { id: "live.fence_stop.live", to: "live" };
      }
      if (type === "successor_created") {
        return { id: "live.successor_created.terminal", to: "terminal" };
      }
      return null;
    default:
      return null;
  }
}
