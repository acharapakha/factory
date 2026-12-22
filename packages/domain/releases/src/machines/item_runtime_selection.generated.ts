// generated from machines/item_runtime_selection.machine.json by `sim gen`; do not edit

export const ITEM_RUNTIME_SELECTION_STATES = [
  "unadmitted",
  "admitted",
  "stage_active",
  "between_stages",
  "migrated",
  "parked_runtime_revoked",
  "parked_migration_required",
  "finished",
] as const;
export const ITEM_RUNTIME_SELECTION_FINAL = [
  "finished",
  "migrated",
] as const;
export const ITEM_RUNTIME_SELECTION_EVENTS = [
  "eligible_release_selected",
  "stage_entered",
  "provision_session",
  "retry_or_failover",
  "native_resume",
  "rework_edge",
  "stage_exited",
  "migration_authorized",
  "runtime_revoked",
  "manifest_revoked",
  "new_eligible_set_promoted",
  "item_finished",
] as const;
export const ITEM_RUNTIME_SELECTION_GUARDS = [
  "substitute_available",
  "migration_authorized",
] as const;

export type ItemRuntimeSelectionTag = (typeof ITEM_RUNTIME_SELECTION_STATES)[number];
export type ItemRuntimeSelectionEventType = (typeof ITEM_RUNTIME_SELECTION_EVENTS)[number];
export type ItemRuntimeSelectionGuard = (typeof ITEM_RUNTIME_SELECTION_GUARDS)[number];
export type ItemRuntimeSelectionTransitionId =
  | "unadmitted.eligible_release_selected.admitted"
  | "admitted.stage_entered.stage_active"
  | "between_stages.stage_entered.stage_active"
  | "stage_active.provision_session.stage_active"
  | "stage_active.retry_or_failover.stage_active"
  | "stage_active.native_resume.stage_active"
  | "stage_active.rework_edge.between_stages"
  | "stage_active.stage_exited.between_stages"
  | "between_stages.migration_authorized.migrated"
  | "stage_active.runtime_revoked.stage_active"
  | "stage_active.runtime_revoked.parked_runtime_revoked"
  | "stage_active.manifest_revoked.migrated"
  | "between_stages.manifest_revoked.migrated"
  | "stage_active.manifest_revoked.parked_migration_required"
  | "between_stages.manifest_revoked.parked_migration_required"
  | "parked_runtime_revoked.new_eligible_set_promoted.stage_active"
  | "parked_migration_required.migration_authorized.migrated"
  | "between_stages.item_finished.finished";

export const ITEM_RUNTIME_SELECTION_INITIAL = "unadmitted" satisfies ItemRuntimeSelectionTag;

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
export function itemRuntimeSelectionStep(
  tag: ItemRuntimeSelectionTag,
  type: ItemRuntimeSelectionEventType,
  guard: (g: ItemRuntimeSelectionGuard) => boolean,
): { id: ItemRuntimeSelectionTransitionId; to: ItemRuntimeSelectionTag } | null {
  switch (tag) {
    case "unadmitted":
      if (type === "eligible_release_selected") {
        return { id: "unadmitted.eligible_release_selected.admitted", to: "admitted" };
      }
      return null;
    case "admitted":
      if (type === "stage_entered") {
        return { id: "admitted.stage_entered.stage_active", to: "stage_active" };
      }
      return null;
    case "between_stages":
      if (type === "stage_entered") {
        return { id: "between_stages.stage_entered.stage_active", to: "stage_active" };
      }
      if (type === "migration_authorized") {
        return { id: "between_stages.migration_authorized.migrated", to: "migrated" };
      }
      if (type === "manifest_revoked") {
        if (guard("migration_authorized")) return { id: "between_stages.manifest_revoked.migrated", to: "migrated" };
        return { id: "between_stages.manifest_revoked.parked_migration_required", to: "parked_migration_required" };
      }
      if (type === "item_finished") {
        return { id: "between_stages.item_finished.finished", to: "finished" };
      }
      return null;
    case "stage_active":
      if (type === "provision_session") {
        return { id: "stage_active.provision_session.stage_active", to: "stage_active" };
      }
      if (type === "retry_or_failover") {
        return { id: "stage_active.retry_or_failover.stage_active", to: "stage_active" };
      }
      if (type === "native_resume") {
        return { id: "stage_active.native_resume.stage_active", to: "stage_active" };
      }
      if (type === "rework_edge") {
        return { id: "stage_active.rework_edge.between_stages", to: "between_stages" };
      }
      if (type === "stage_exited") {
        return { id: "stage_active.stage_exited.between_stages", to: "between_stages" };
      }
      if (type === "runtime_revoked") {
        if (guard("substitute_available")) return { id: "stage_active.runtime_revoked.stage_active", to: "stage_active" };
        return { id: "stage_active.runtime_revoked.parked_runtime_revoked", to: "parked_runtime_revoked" };
      }
      if (type === "manifest_revoked") {
        if (guard("migration_authorized")) return { id: "stage_active.manifest_revoked.migrated", to: "migrated" };
        return { id: "stage_active.manifest_revoked.parked_migration_required", to: "parked_migration_required" };
      }
      return null;
    case "parked_runtime_revoked":
      if (type === "new_eligible_set_promoted") {
        return { id: "parked_runtime_revoked.new_eligible_set_promoted.stage_active", to: "stage_active" };
      }
      return null;
    case "parked_migration_required":
      if (type === "migration_authorized") {
        return { id: "parked_migration_required.migration_authorized.migrated", to: "migrated" };
      }
      return null;
    default:
      return null;
  }
}
