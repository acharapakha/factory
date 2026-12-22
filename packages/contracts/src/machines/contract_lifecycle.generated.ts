// generated from machines/contract_lifecycle.machine.json by `sim gen`; do not edit

export const CONTRACT_LIFECYCLE_STATES = [
  "draft",
  "published",
  "deprecated",
  "internal_only",
  "historical_only",
  "retired",
] as const;
export const CONTRACT_LIFECYCLE_FINAL = [
  "retired",
] as const;
export const CONTRACT_LIFECYCLE_EVENTS = [
  "checks_pass",
  "successor_current",
  "left_public_window",
  "last_consumer_drained",
  "retirement_checks_pass",
] as const;
export const CONTRACT_LIFECYCLE_GUARDS = [
  "live_consumers_remain",
] as const;

export type ContractLifecycleTag = (typeof CONTRACT_LIFECYCLE_STATES)[number];
export type ContractLifecycleEventType = (typeof CONTRACT_LIFECYCLE_EVENTS)[number];
export type ContractLifecycleGuard = (typeof CONTRACT_LIFECYCLE_GUARDS)[number];
export type ContractLifecycleTransitionId =
  | "draft.checks_pass.published"
  | "published.successor_current.deprecated"
  | "deprecated.left_public_window.internal_only"
  | "deprecated.left_public_window.historical_only"
  | "internal_only.last_consumer_drained.historical_only"
  | "historical_only.retirement_checks_pass.retired";

export const CONTRACT_LIFECYCLE_INITIAL = "draft" satisfies ContractLifecycleTag;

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
export function contractLifecycleStep(
  tag: ContractLifecycleTag,
  type: ContractLifecycleEventType,
  guard: (g: ContractLifecycleGuard) => boolean,
): { id: ContractLifecycleTransitionId; to: ContractLifecycleTag } | null {
  switch (tag) {
    case "draft":
      if (type === "checks_pass") {
        return { id: "draft.checks_pass.published", to: "published" };
      }
      return null;
    case "published":
      if (type === "successor_current") {
        return { id: "published.successor_current.deprecated", to: "deprecated" };
      }
      return null;
    case "deprecated":
      if (type === "left_public_window") {
        if (guard("live_consumers_remain")) return { id: "deprecated.left_public_window.internal_only", to: "internal_only" };
        return { id: "deprecated.left_public_window.historical_only", to: "historical_only" };
      }
      return null;
    case "internal_only":
      if (type === "last_consumer_drained") {
        return { id: "internal_only.last_consumer_drained.historical_only", to: "historical_only" };
      }
      return null;
    case "historical_only":
      if (type === "retirement_checks_pass") {
        return { id: "historical_only.retirement_checks_pass.retired", to: "retired" };
      }
      return null;
    default:
      return null;
  }
}
