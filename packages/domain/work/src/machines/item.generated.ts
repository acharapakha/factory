// generated from machines/item.machine.json by `sim gen`; do not edit

export const ITEM_STATES = [
  "received",
  "triaging",
  "ready",
  "awaiting_type",
  "running",
  "paused",
  "parked_migration",
  "parked_runtime",
  "stopping",
  "delivered",
  "failed",
  "closed",
  "cancelled",
] as const;
export const ITEM_FINAL = [
  "closed",
  "failed",
  "cancelled",
] as const;
export const ITEM_EVENTS = [
  "triage_started",
  "type_proposed",
  "type_confirmed",
  "pipeline_started",
  "human_pause",
  "checkin_stop",
  "human_resume",
  "pipeline_completed",
  "pipeline_stopped",
  "observe_window_elapsed",
  "human_cancel",
  "cancel_finished",
  "migration_required",
  "runtime_unavailable",
  "migration_completed",
  "runtime_available",
] as const;
export const ITEM_GUARDS = [
  "confident",
  "outcomes_complete",
] as const;

export type ItemTag = (typeof ITEM_STATES)[number];
export type ItemEventType = (typeof ITEM_EVENTS)[number];
export type ItemGuard = (typeof ITEM_GUARDS)[number];
export type ItemTransitionId =
  | "received.triage_started.triaging"
  | "triaging.type_proposed.ready"
  | "triaging.type_proposed.awaiting_type"
  | "awaiting_type.type_confirmed.ready"
  | "ready.pipeline_started.running"
  | "running.human_pause.paused"
  | "running.checkin_stop.paused"
  | "paused.human_resume.running"
  | "running.pipeline_completed.delivered"
  | "received.pipeline_stopped.failed"
  | "triaging.pipeline_stopped.failed"
  | "awaiting_type.pipeline_stopped.failed"
  | "ready.pipeline_stopped.failed"
  | "running.pipeline_stopped.failed"
  | "paused.pipeline_stopped.failed"
  | "parked_migration.pipeline_stopped.failed"
  | "parked_runtime.pipeline_stopped.failed"
  | "delivered.observe_window_elapsed.closed"
  | "received.human_cancel.stopping"
  | "triaging.human_cancel.stopping"
  | "awaiting_type.human_cancel.stopping"
  | "ready.human_cancel.stopping"
  | "running.human_cancel.stopping"
  | "paused.human_cancel.stopping"
  | "running.migration_required.parked_migration"
  | "running.runtime_unavailable.parked_runtime"
  | "parked_migration.migration_completed.running"
  | "parked_runtime.runtime_available.running"
  | "parked_migration.human_cancel.stopping"
  | "parked_runtime.human_cancel.stopping"
  | "stopping.cancel_finished.cancelled"
  | "stopping.pipeline_completed.delivered"
  | "stopping.pipeline_stopped.failed";

export const ITEM_INITIAL = "received" satisfies ItemTag;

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
export function itemStep(
  tag: ItemTag,
  type: ItemEventType,
  guard: (g: ItemGuard) => boolean,
): { id: ItemTransitionId; to: ItemTag } | null {
  switch (tag) {
    case "received":
      if (type === "triage_started") {
        return { id: "received.triage_started.triaging", to: "triaging" };
      }
      if (type === "pipeline_stopped") {
        return { id: "received.pipeline_stopped.failed", to: "failed" };
      }
      if (type === "human_cancel") {
        return { id: "received.human_cancel.stopping", to: "stopping" };
      }
      return null;
    case "triaging":
      if (type === "type_proposed") {
        if (guard("confident")) return { id: "triaging.type_proposed.ready", to: "ready" };
        return { id: "triaging.type_proposed.awaiting_type", to: "awaiting_type" };
      }
      if (type === "pipeline_stopped") {
        return { id: "triaging.pipeline_stopped.failed", to: "failed" };
      }
      if (type === "human_cancel") {
        return { id: "triaging.human_cancel.stopping", to: "stopping" };
      }
      return null;
    case "awaiting_type":
      if (type === "type_confirmed") {
        return { id: "awaiting_type.type_confirmed.ready", to: "ready" };
      }
      if (type === "pipeline_stopped") {
        return { id: "awaiting_type.pipeline_stopped.failed", to: "failed" };
      }
      if (type === "human_cancel") {
        return { id: "awaiting_type.human_cancel.stopping", to: "stopping" };
      }
      return null;
    case "ready":
      if (type === "pipeline_started") {
        return { id: "ready.pipeline_started.running", to: "running" };
      }
      if (type === "pipeline_stopped") {
        return { id: "ready.pipeline_stopped.failed", to: "failed" };
      }
      if (type === "human_cancel") {
        return { id: "ready.human_cancel.stopping", to: "stopping" };
      }
      return null;
    case "running":
      if (type === "human_pause") {
        return { id: "running.human_pause.paused", to: "paused" };
      }
      if (type === "checkin_stop") {
        return { id: "running.checkin_stop.paused", to: "paused" };
      }
      if (type === "pipeline_completed") {
        if (guard("outcomes_complete")) return { id: "running.pipeline_completed.delivered", to: "delivered" };
        return null;
      }
      if (type === "pipeline_stopped") {
        return { id: "running.pipeline_stopped.failed", to: "failed" };
      }
      if (type === "human_cancel") {
        return { id: "running.human_cancel.stopping", to: "stopping" };
      }
      if (type === "migration_required") {
        return { id: "running.migration_required.parked_migration", to: "parked_migration" };
      }
      if (type === "runtime_unavailable") {
        return { id: "running.runtime_unavailable.parked_runtime", to: "parked_runtime" };
      }
      return null;
    case "paused":
      if (type === "human_resume") {
        return { id: "paused.human_resume.running", to: "running" };
      }
      if (type === "pipeline_stopped") {
        return { id: "paused.pipeline_stopped.failed", to: "failed" };
      }
      if (type === "human_cancel") {
        return { id: "paused.human_cancel.stopping", to: "stopping" };
      }
      return null;
    case "parked_migration":
      if (type === "pipeline_stopped") {
        return { id: "parked_migration.pipeline_stopped.failed", to: "failed" };
      }
      if (type === "migration_completed") {
        return { id: "parked_migration.migration_completed.running", to: "running" };
      }
      if (type === "human_cancel") {
        return { id: "parked_migration.human_cancel.stopping", to: "stopping" };
      }
      return null;
    case "parked_runtime":
      if (type === "pipeline_stopped") {
        return { id: "parked_runtime.pipeline_stopped.failed", to: "failed" };
      }
      if (type === "runtime_available") {
        return { id: "parked_runtime.runtime_available.running", to: "running" };
      }
      if (type === "human_cancel") {
        return { id: "parked_runtime.human_cancel.stopping", to: "stopping" };
      }
      return null;
    case "delivered":
      if (type === "observe_window_elapsed") {
        return { id: "delivered.observe_window_elapsed.closed", to: "closed" };
      }
      return null;
    case "stopping":
      if (type === "cancel_finished") {
        return { id: "stopping.cancel_finished.cancelled", to: "cancelled" };
      }
      if (type === "pipeline_completed") {
        if (guard("outcomes_complete")) return { id: "stopping.pipeline_completed.delivered", to: "delivered" };
        return null;
      }
      if (type === "pipeline_stopped") {
        return { id: "stopping.pipeline_stopped.failed", to: "failed" };
      }
      return null;
    default:
      return null;
  }
}
