// generated from machines/task.machine.json by `sim gen`; do not edit

export const TASK_STATES = [
  "pending",
  "ready",
  "running",
  "waiting_capacity",
  "waiting_lease",
  "waiting_answer",
  "waiting_approval",
  "waiting_human_step",
  "waiting_linked_item",
  "waiting_quota",
  "waiting_credential",
  "done",
  "failed",
  "cancelled",
] as const;
export const TASK_FINAL = [
  "done",
  "failed",
  "cancelled",
] as const;
export const TASK_EVENTS = [
  "deps_satisfied",
  "run_started",
  "slot_unavailable",
  "lease_queued",
  "ask_sent",
  "approval_opened",
  "human_step_opened",
  "spawn_edge_taken",
  "binding_exhausted",
  "no_credential",
  "slots_granted",
  "lease_granted",
  "lease_denied",
  "answer",
  "no_answer",
  "approved",
  "denied",
  "expired",
  "human_step_done",
  "human_step_cancelled",
  "linked_resumed",
  "quota_reset",
  "failover_decided",
  "credential_provided",
  "result_accepted",
  "failed_after_retries",
  "task_cancelled",
  "linked_superseded",
  "linked_ended_unresolved",
] as const;
export const TASK_GUARDS = [] as const;

export type TaskTag = (typeof TASK_STATES)[number];
export type TaskEventType = (typeof TASK_EVENTS)[number];
export type TaskGuard = (typeof TASK_GUARDS)[number];
export type TaskTransitionId =
  | "pending.deps_satisfied.ready"
  | "ready.run_started.running"
  | "running.slot_unavailable.waiting_capacity"
  | "running.lease_queued.waiting_lease"
  | "running.ask_sent.waiting_answer"
  | "running.approval_opened.waiting_approval"
  | "running.human_step_opened.waiting_human_step"
  | "running.spawn_edge_taken.waiting_linked_item"
  | "running.binding_exhausted.waiting_quota"
  | "running.no_credential.waiting_credential"
  | "waiting_capacity.slots_granted.ready"
  | "waiting_lease.lease_granted.ready"
  | "waiting_lease.lease_denied.ready"
  | "waiting_answer.answer.ready"
  | "waiting_answer.no_answer.ready"
  | "waiting_approval.approved.ready"
  | "waiting_approval.denied.ready"
  | "waiting_approval.expired.ready"
  | "waiting_human_step.human_step_done.ready"
  | "waiting_human_step.human_step_cancelled.ready"
  | "waiting_linked_item.linked_resumed.ready"
  | "waiting_quota.quota_reset.ready"
  | "waiting_quota.failover_decided.ready"
  | "waiting_credential.credential_provided.ready"
  | "waiting_credential.human_step_done.ready"
  | "running.result_accepted.done"
  | "running.failed_after_retries.failed"
  | "pending.task_cancelled.cancelled"
  | "ready.task_cancelled.cancelled"
  | "running.task_cancelled.cancelled"
  | "waiting_capacity.task_cancelled.cancelled"
  | "waiting_lease.task_cancelled.cancelled"
  | "waiting_answer.task_cancelled.cancelled"
  | "waiting_approval.task_cancelled.cancelled"
  | "waiting_human_step.task_cancelled.cancelled"
  | "waiting_linked_item.task_cancelled.cancelled"
  | "waiting_quota.task_cancelled.cancelled"
  | "waiting_credential.task_cancelled.cancelled"
  | "waiting_linked_item.linked_superseded.done"
  | "waiting_linked_item.linked_ended_unresolved.failed";

export const TASK_INITIAL = "pending" satisfies TaskTag;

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
export function taskStep(
  tag: TaskTag,
  type: TaskEventType,
  _guard: (g: TaskGuard) => boolean,
): { id: TaskTransitionId; to: TaskTag } | null {
  switch (tag) {
    case "pending":
      if (type === "deps_satisfied") {
        return { id: "pending.deps_satisfied.ready", to: "ready" };
      }
      if (type === "task_cancelled") {
        return { id: "pending.task_cancelled.cancelled", to: "cancelled" };
      }
      return null;
    case "ready":
      if (type === "run_started") {
        return { id: "ready.run_started.running", to: "running" };
      }
      if (type === "task_cancelled") {
        return { id: "ready.task_cancelled.cancelled", to: "cancelled" };
      }
      return null;
    case "running":
      if (type === "slot_unavailable") {
        return { id: "running.slot_unavailable.waiting_capacity", to: "waiting_capacity" };
      }
      if (type === "lease_queued") {
        return { id: "running.lease_queued.waiting_lease", to: "waiting_lease" };
      }
      if (type === "ask_sent") {
        return { id: "running.ask_sent.waiting_answer", to: "waiting_answer" };
      }
      if (type === "approval_opened") {
        return { id: "running.approval_opened.waiting_approval", to: "waiting_approval" };
      }
      if (type === "human_step_opened") {
        return { id: "running.human_step_opened.waiting_human_step", to: "waiting_human_step" };
      }
      if (type === "spawn_edge_taken") {
        return { id: "running.spawn_edge_taken.waiting_linked_item", to: "waiting_linked_item" };
      }
      if (type === "binding_exhausted") {
        return { id: "running.binding_exhausted.waiting_quota", to: "waiting_quota" };
      }
      if (type === "no_credential") {
        return { id: "running.no_credential.waiting_credential", to: "waiting_credential" };
      }
      if (type === "result_accepted") {
        return { id: "running.result_accepted.done", to: "done" };
      }
      if (type === "failed_after_retries") {
        return { id: "running.failed_after_retries.failed", to: "failed" };
      }
      if (type === "task_cancelled") {
        return { id: "running.task_cancelled.cancelled", to: "cancelled" };
      }
      return null;
    case "waiting_capacity":
      if (type === "slots_granted") {
        return { id: "waiting_capacity.slots_granted.ready", to: "ready" };
      }
      if (type === "task_cancelled") {
        return { id: "waiting_capacity.task_cancelled.cancelled", to: "cancelled" };
      }
      return null;
    case "waiting_lease":
      if (type === "lease_granted") {
        return { id: "waiting_lease.lease_granted.ready", to: "ready" };
      }
      if (type === "lease_denied") {
        return { id: "waiting_lease.lease_denied.ready", to: "ready" };
      }
      if (type === "task_cancelled") {
        return { id: "waiting_lease.task_cancelled.cancelled", to: "cancelled" };
      }
      return null;
    case "waiting_answer":
      if (type === "answer") {
        return { id: "waiting_answer.answer.ready", to: "ready" };
      }
      if (type === "no_answer") {
        return { id: "waiting_answer.no_answer.ready", to: "ready" };
      }
      if (type === "task_cancelled") {
        return { id: "waiting_answer.task_cancelled.cancelled", to: "cancelled" };
      }
      return null;
    case "waiting_approval":
      if (type === "approved") {
        return { id: "waiting_approval.approved.ready", to: "ready" };
      }
      if (type === "denied") {
        return { id: "waiting_approval.denied.ready", to: "ready" };
      }
      if (type === "expired") {
        return { id: "waiting_approval.expired.ready", to: "ready" };
      }
      if (type === "task_cancelled") {
        return { id: "waiting_approval.task_cancelled.cancelled", to: "cancelled" };
      }
      return null;
    case "waiting_human_step":
      if (type === "human_step_done") {
        return { id: "waiting_human_step.human_step_done.ready", to: "ready" };
      }
      if (type === "human_step_cancelled") {
        return { id: "waiting_human_step.human_step_cancelled.ready", to: "ready" };
      }
      if (type === "task_cancelled") {
        return { id: "waiting_human_step.task_cancelled.cancelled", to: "cancelled" };
      }
      return null;
    case "waiting_linked_item":
      if (type === "linked_resumed") {
        return { id: "waiting_linked_item.linked_resumed.ready", to: "ready" };
      }
      if (type === "task_cancelled") {
        return { id: "waiting_linked_item.task_cancelled.cancelled", to: "cancelled" };
      }
      if (type === "linked_superseded") {
        return { id: "waiting_linked_item.linked_superseded.done", to: "done" };
      }
      if (type === "linked_ended_unresolved") {
        return { id: "waiting_linked_item.linked_ended_unresolved.failed", to: "failed" };
      }
      return null;
    case "waiting_quota":
      if (type === "quota_reset") {
        return { id: "waiting_quota.quota_reset.ready", to: "ready" };
      }
      if (type === "failover_decided") {
        return { id: "waiting_quota.failover_decided.ready", to: "ready" };
      }
      if (type === "task_cancelled") {
        return { id: "waiting_quota.task_cancelled.cancelled", to: "cancelled" };
      }
      return null;
    case "waiting_credential":
      if (type === "credential_provided") {
        return { id: "waiting_credential.credential_provided.ready", to: "ready" };
      }
      if (type === "human_step_done") {
        return { id: "waiting_credential.human_step_done.ready", to: "ready" };
      }
      if (type === "task_cancelled") {
        return { id: "waiting_credential.task_cancelled.cancelled", to: "cancelled" };
      }
      return null;
    default:
      return null;
  }
}
