// generated from machines/resource_lifecycle.machine.json by `sim gen`; do not edit

export const RESOURCE_LIFECYCLE_STATES = [
  "registering",
  "active",
  "unhealthy",
  "draining",
  "retired",
  "registration_failed",
] as const;
export const RESOURCE_LIFECYCLE_FINAL = [
  "retired",
  "registration_failed",
] as const;
export const RESOURCE_LIFECYCLE_EVENTS = [
  "setup_succeeded",
  "setup_failed",
  "health_failed",
  "retire_requested",
  "health_restored",
  "last_lease_cleared",
] as const;
export const RESOURCE_LIFECYCLE_GUARDS = [
  "execution_site_is_control",
  "no_active_leases",
] as const;

export type ResourceLifecycleTag = (typeof RESOURCE_LIFECYCLE_STATES)[number];
export type ResourceLifecycleEventType = (typeof RESOURCE_LIFECYCLE_EVENTS)[number];
export type ResourceLifecycleGuard = (typeof RESOURCE_LIFECYCLE_GUARDS)[number];
export type ResourceLifecycleTransitionId =
  | "registering.setup_succeeded.active"
  | "registering.setup_failed.registration_failed"
  | "active.health_failed.unhealthy"
  | "active.retire_requested.retired"
  | "active.retire_requested.draining"
  | "unhealthy.health_restored.active"
  | "unhealthy.retire_requested.retired"
  | "unhealthy.retire_requested.draining"
  | "draining.last_lease_cleared.retired";

export const RESOURCE_LIFECYCLE_INITIAL = "registering" satisfies ResourceLifecycleTag;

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
export function resourceLifecycleStep(
  tag: ResourceLifecycleTag,
  type: ResourceLifecycleEventType,
  guard: (g: ResourceLifecycleGuard) => boolean,
): { id: ResourceLifecycleTransitionId; to: ResourceLifecycleTag } | null {
  switch (tag) {
    case "registering":
      if (type === "setup_succeeded") {
        if (guard("execution_site_is_control")) return { id: "registering.setup_succeeded.active", to: "active" };
        return null;
      }
      if (type === "setup_failed") {
        return { id: "registering.setup_failed.registration_failed", to: "registration_failed" };
      }
      return null;
    case "active":
      if (type === "health_failed") {
        return { id: "active.health_failed.unhealthy", to: "unhealthy" };
      }
      if (type === "retire_requested") {
        if (guard("no_active_leases")) return { id: "active.retire_requested.retired", to: "retired" };
        return { id: "active.retire_requested.draining", to: "draining" };
      }
      return null;
    case "unhealthy":
      if (type === "health_restored") {
        return { id: "unhealthy.health_restored.active", to: "active" };
      }
      if (type === "retire_requested") {
        if (guard("no_active_leases")) return { id: "unhealthy.retire_requested.retired", to: "retired" };
        return { id: "unhealthy.retire_requested.draining", to: "draining" };
      }
      return null;
    case "draining":
      if (type === "last_lease_cleared") {
        if (guard("no_active_leases")) return { id: "draining.last_lease_cleared.retired", to: "retired" };
        return null;
      }
      return null;
    default:
      return null;
  }
}
