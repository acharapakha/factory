// generated from machines/reconciler_pass.machine.json by `sim gen`; do not edit

export const RECONCILER_PASS_STATES = [
  "scheduled",
  "scanning",
  "consistent",
  "divergent",
  "flagged",
] as const;
export const RECONCILER_PASS_FINAL = [
  "consistent",
  "flagged",
] as const;
export const RECONCILER_PASS_EVENTS = [
  "start",
  "no_differences",
  "differences",
  "divergence_recorded",
] as const;
export const RECONCILER_PASS_GUARDS = [] as const;

export type ReconcilerPassTag = (typeof RECONCILER_PASS_STATES)[number];
export type ReconcilerPassEventType = (typeof RECONCILER_PASS_EVENTS)[number];
export type ReconcilerPassGuard = (typeof RECONCILER_PASS_GUARDS)[number];
export type ReconcilerPassTransitionId =
  | "scheduled.start.scanning"
  | "scanning.no_differences.consistent"
  | "scanning.differences.divergent"
  | "divergent.divergence_recorded.flagged";

export const RECONCILER_PASS_INITIAL = "scheduled" satisfies ReconcilerPassTag;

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
export function reconcilerPassStep(
  tag: ReconcilerPassTag,
  type: ReconcilerPassEventType,
  _guard: (g: ReconcilerPassGuard) => boolean,
): { id: ReconcilerPassTransitionId; to: ReconcilerPassTag } | null {
  switch (tag) {
    case "scheduled":
      if (type === "start") {
        return { id: "scheduled.start.scanning", to: "scanning" };
      }
      return null;
    case "scanning":
      if (type === "no_differences") {
        return { id: "scanning.no_differences.consistent", to: "consistent" };
      }
      if (type === "differences") {
        return { id: "scanning.differences.divergent", to: "divergent" };
      }
      return null;
    case "divergent":
      if (type === "divergence_recorded") {
        return { id: "divergent.divergence_recorded.flagged", to: "flagged" };
      }
      return null;
    default:
      return null;
  }
}
