// generated from machines/stage_traversal.machine.json by `sim gen`; do not edit

export const STAGE_TRAVERSAL_STATES = [
  "pending",
  "resolving_runtime",
  "planning",
  "running",
  "blocked_runtime",
  "gating",
  "exited",
] as const;
export const STAGE_TRAVERSAL_FINAL = [
  "exited",
] as const;
export const STAGE_TRAVERSAL_EVENTS = [
  "stage_entered",
  "runtime_resolved",
  "runtime_unavailable",
  "plan_accepted",
  "all_tasks_done",
  "task_failed_after_retries",
  "runtime_revoked",
  "all_gates_resolved",
  "runtime_available",
  "plan_rejected",
] as const;
export const STAGE_TRAVERSAL_GUARDS = [
  "fan_out",
  "affects_this_set",
] as const;

export type StageTraversalTag = (typeof STAGE_TRAVERSAL_STATES)[number];
export type StageTraversalEventType = (typeof STAGE_TRAVERSAL_EVENTS)[number];
export type StageTraversalGuard = (typeof STAGE_TRAVERSAL_GUARDS)[number];
export type StageTraversalTransitionId =
  | "pending.stage_entered.resolving_runtime"
  | "resolving_runtime.runtime_resolved.planning"
  | "resolving_runtime.runtime_resolved.running"
  | "resolving_runtime.runtime_unavailable.blocked_runtime"
  | "planning.plan_accepted.running"
  | "running.all_tasks_done.gating"
  | "running.task_failed_after_retries.gating"
  | "running.runtime_revoked.resolving_runtime"
  | "gating.all_gates_resolved.exited"
  | "blocked_runtime.runtime_available.resolving_runtime"
  | "planning.plan_rejected.gating"
  | "running.runtime_revoked.running"
  | "resolving_runtime.runtime_revoked.resolving_runtime"
  | "planning.runtime_revoked.resolving_runtime"
  | "planning.runtime_revoked.planning"
  | "gating.runtime_revoked.resolving_runtime"
  | "gating.runtime_revoked.gating";

export const STAGE_TRAVERSAL_INITIAL = "pending" satisfies StageTraversalTag;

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
export function stageTraversalStep(
  tag: StageTraversalTag,
  type: StageTraversalEventType,
  guard: (g: StageTraversalGuard) => boolean,
): { id: StageTraversalTransitionId; to: StageTraversalTag } | null {
  switch (tag) {
    case "pending":
      if (type === "stage_entered") {
        return { id: "pending.stage_entered.resolving_runtime", to: "resolving_runtime" };
      }
      return null;
    case "resolving_runtime":
      if (type === "runtime_resolved") {
        if (guard("fan_out")) return { id: "resolving_runtime.runtime_resolved.planning", to: "planning" };
        return { id: "resolving_runtime.runtime_resolved.running", to: "running" };
      }
      if (type === "runtime_unavailable") {
        return { id: "resolving_runtime.runtime_unavailable.blocked_runtime", to: "blocked_runtime" };
      }
      if (type === "runtime_revoked") {
        return { id: "resolving_runtime.runtime_revoked.resolving_runtime", to: "resolving_runtime" };
      }
      return null;
    case "planning":
      if (type === "plan_accepted") {
        return { id: "planning.plan_accepted.running", to: "running" };
      }
      if (type === "plan_rejected") {
        return { id: "planning.plan_rejected.gating", to: "gating" };
      }
      if (type === "runtime_revoked") {
        if (guard("affects_this_set")) return { id: "planning.runtime_revoked.resolving_runtime", to: "resolving_runtime" };
        return { id: "planning.runtime_revoked.planning", to: "planning" };
      }
      return null;
    case "running":
      if (type === "all_tasks_done") {
        return { id: "running.all_tasks_done.gating", to: "gating" };
      }
      if (type === "task_failed_after_retries") {
        return { id: "running.task_failed_after_retries.gating", to: "gating" };
      }
      if (type === "runtime_revoked") {
        if (guard("affects_this_set")) return { id: "running.runtime_revoked.resolving_runtime", to: "resolving_runtime" };
        return { id: "running.runtime_revoked.running", to: "running" };
      }
      return null;
    case "gating":
      if (type === "all_gates_resolved") {
        return { id: "gating.all_gates_resolved.exited", to: "exited" };
      }
      if (type === "runtime_revoked") {
        if (guard("affects_this_set")) return { id: "gating.runtime_revoked.resolving_runtime", to: "resolving_runtime" };
        return { id: "gating.runtime_revoked.gating", to: "gating" };
      }
      return null;
    case "blocked_runtime":
      if (type === "runtime_available") {
        return { id: "blocked_runtime.runtime_available.resolving_runtime", to: "resolving_runtime" };
      }
      return null;
    default:
      return null;
  }
}
