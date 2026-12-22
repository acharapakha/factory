// generated from machines/project_lifecycle.machine.json by `sim gen`; do not edit

export const PROJECT_LIFECYCLE_STATES = [
  "provisioning",
  "active",
  "suspended",
  "archived",
  "provisioning_failed",
] as const;
export const PROJECT_LIFECYCLE_FINAL = [
  "archived",
] as const;
export const PROJECT_LIFECYCLE_EVENTS = [
  "all_scopes_self_checked",
  "owner_suspend",
  "owner_resume",
  "owner_archive_t3",
  "self_check_failed",
  "provision_retried",
] as const;
export const PROJECT_LIFECYCLE_GUARDS = [
  "archive_ready",
] as const;

export type ProjectLifecycleTag = (typeof PROJECT_LIFECYCLE_STATES)[number];
export type ProjectLifecycleEventType = (typeof PROJECT_LIFECYCLE_EVENTS)[number];
export type ProjectLifecycleGuard = (typeof PROJECT_LIFECYCLE_GUARDS)[number];
export type ProjectLifecycleTransitionId =
  | "provisioning.all_scopes_self_checked.active"
  | "active.owner_suspend.suspended"
  | "suspended.owner_resume.active"
  | "active.owner_archive_t3.archived"
  | "suspended.owner_archive_t3.archived"
  | "provisioning.self_check_failed.provisioning_failed"
  | "provisioning_failed.provision_retried.provisioning"
  | "provisioning_failed.owner_archive_t3.archived";

export const PROJECT_LIFECYCLE_INITIAL = "provisioning" satisfies ProjectLifecycleTag;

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
export function projectLifecycleStep(
  tag: ProjectLifecycleTag,
  type: ProjectLifecycleEventType,
  guard: (g: ProjectLifecycleGuard) => boolean,
): { id: ProjectLifecycleTransitionId; to: ProjectLifecycleTag } | null {
  switch (tag) {
    case "provisioning":
      if (type === "all_scopes_self_checked") {
        return { id: "provisioning.all_scopes_self_checked.active", to: "active" };
      }
      if (type === "self_check_failed") {
        return { id: "provisioning.self_check_failed.provisioning_failed", to: "provisioning_failed" };
      }
      return null;
    case "active":
      if (type === "owner_suspend") {
        return { id: "active.owner_suspend.suspended", to: "suspended" };
      }
      if (type === "owner_archive_t3") {
        if (guard("archive_ready")) return { id: "active.owner_archive_t3.archived", to: "archived" };
        return null;
      }
      return null;
    case "suspended":
      if (type === "owner_resume") {
        return { id: "suspended.owner_resume.active", to: "active" };
      }
      if (type === "owner_archive_t3") {
        if (guard("archive_ready")) return { id: "suspended.owner_archive_t3.archived", to: "archived" };
        return null;
      }
      return null;
    case "provisioning_failed":
      if (type === "provision_retried") {
        return { id: "provisioning_failed.provision_retried.provisioning", to: "provisioning" };
      }
      if (type === "owner_archive_t3") {
        if (guard("archive_ready")) return { id: "provisioning_failed.owner_archive_t3.archived", to: "archived" };
        return null;
      }
      return null;
    default:
      return null;
  }
}
