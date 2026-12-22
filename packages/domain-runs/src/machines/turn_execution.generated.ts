// generated from machines/turn_execution.machine.json by `sim gen`; do not edit

export const TURN_EXECUTION_STATES = [
  "binding_batch",
  "presenting",
  "awaiting_input_handoff",
  "executing",
  "recovering_handoff",
  "committing",
  "stopping_handoff",
  "limit_hit",
  "idle_handoff",
  "awaiting_approval_handoff",
  "completed_handoff",
  "attempt_superseded_exit",
  "suspended_handoff",
  "failover_handoff",
  "abandoned_handoff",
] as const;
export const TURN_EXECUTION_FINAL = [
  "awaiting_input_handoff",
  "idle_handoff",
  "awaiting_approval_handoff",
  "completed_handoff",
  "stopping_handoff",
  "suspended_handoff",
  "failover_handoff",
  "attempt_superseded_exit",
  "abandoned_handoff",
] as const;
export const TURN_EXECUTION_EVENTS = [
  "batch_bound",
  "inbox_empty",
  "delivery_refused_by_policy",
  "adapter_turn_started",
  "crash_before_input",
  "adapter_incompatible",
  "adapter_turn_completed",
  "cmd_authorized_stop",
  "cmd_cancel",
  "run_fenced",
  "adapter_turn_limit",
  "process_killed",
  "heartbeat_lost",
  "adapter_error",
  "turn_committed",
  "attempt_superseded",
  "policy_wait_reset",
  "policy_failover_next_profile",
  "attempt_replaced",
  "provider_down",
  "commit_retry",
  "journal_limit",
  "recovery_exhausted",
] as const;
export const TURN_EXECUTION_GUARDS = [
  "objective_waiting",
  "end_or_max_steps",
  "waiting",
  "approval_required",
  "journal_completed",
  "adopted_staged_or_rehydrated",
  "journal_matches",
] as const;

export type TurnExecutionTag = (typeof TURN_EXECUTION_STATES)[number];
export type TurnExecutionEventType = (typeof TURN_EXECUTION_EVENTS)[number];
export type TurnExecutionGuard = (typeof TURN_EXECUTION_GUARDS)[number];
export type TurnExecutionTransitionId =
  | "binding_batch.batch_bound.presenting"
  | "binding_batch.inbox_empty.awaiting_input_handoff"
  | "binding_batch.delivery_refused_by_policy.binding_batch"
  | "presenting.adapter_turn_started.executing"
  | "presenting.crash_before_input.recovering_handoff"
  | "presenting.adapter_incompatible.recovering_handoff"
  | "executing.adapter_turn_completed.committing"
  | "executing.cmd_authorized_stop.stopping_handoff"
  | "executing.cmd_cancel.stopping_handoff"
  | "executing.run_fenced.stopping_handoff"
  | "executing.adapter_turn_limit.limit_hit"
  | "executing.process_killed.recovering_handoff"
  | "executing.heartbeat_lost.recovering_handoff"
  | "executing.adapter_error.recovering_handoff"
  | "committing.turn_committed.idle_handoff"
  | "committing.turn_committed.awaiting_input_handoff"
  | "committing.turn_committed.awaiting_approval_handoff"
  | "committing.turn_committed.completed_handoff"
  | "committing.attempt_superseded.attempt_superseded_exit"
  | "limit_hit.policy_wait_reset.suspended_handoff"
  | "limit_hit.policy_failover_next_profile.failover_handoff"
  | "recovering_handoff.attempt_replaced.committing"
  | "recovering_handoff.attempt_replaced.binding_batch"
  | "recovering_handoff.adapter_incompatible.failover_handoff"
  | "recovering_handoff.provider_down.failover_handoff"
  | "binding_batch.inbox_empty.abandoned_handoff"
  | "committing.commit_retry.committing"
  | "binding_batch.cmd_authorized_stop.stopping_handoff"
  | "binding_batch.cmd_cancel.stopping_handoff"
  | "binding_batch.run_fenced.stopping_handoff"
  | "presenting.cmd_authorized_stop.stopping_handoff"
  | "presenting.cmd_cancel.stopping_handoff"
  | "presenting.run_fenced.stopping_handoff"
  | "committing.cmd_authorized_stop.stopping_handoff"
  | "committing.cmd_cancel.stopping_handoff"
  | "committing.run_fenced.stopping_handoff"
  | "limit_hit.cmd_authorized_stop.stopping_handoff"
  | "limit_hit.cmd_cancel.stopping_handoff"
  | "limit_hit.run_fenced.stopping_handoff"
  | "recovering_handoff.cmd_authorized_stop.stopping_handoff"
  | "recovering_handoff.cmd_cancel.stopping_handoff"
  | "recovering_handoff.run_fenced.stopping_handoff"
  | "recovering_handoff.journal_limit.limit_hit"
  | "recovering_handoff.recovery_exhausted.failover_handoff";

export const TURN_EXECUTION_INITIAL = "binding_batch" satisfies TurnExecutionTag;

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
export function turnExecutionStep(
  tag: TurnExecutionTag,
  type: TurnExecutionEventType,
  guard: (g: TurnExecutionGuard) => boolean,
): { id: TurnExecutionTransitionId; to: TurnExecutionTag } | null {
  switch (tag) {
    case "binding_batch":
      if (type === "batch_bound") {
        return { id: "binding_batch.batch_bound.presenting", to: "presenting" };
      }
      if (type === "inbox_empty") {
        if (guard("objective_waiting")) return { id: "binding_batch.inbox_empty.awaiting_input_handoff", to: "awaiting_input_handoff" };
        return { id: "binding_batch.inbox_empty.abandoned_handoff", to: "abandoned_handoff" };
      }
      if (type === "delivery_refused_by_policy") {
        return { id: "binding_batch.delivery_refused_by_policy.binding_batch", to: "binding_batch" };
      }
      if (type === "cmd_authorized_stop") {
        return { id: "binding_batch.cmd_authorized_stop.stopping_handoff", to: "stopping_handoff" };
      }
      if (type === "cmd_cancel") {
        return { id: "binding_batch.cmd_cancel.stopping_handoff", to: "stopping_handoff" };
      }
      if (type === "run_fenced") {
        return { id: "binding_batch.run_fenced.stopping_handoff", to: "stopping_handoff" };
      }
      return null;
    case "presenting":
      if (type === "adapter_turn_started") {
        return { id: "presenting.adapter_turn_started.executing", to: "executing" };
      }
      if (type === "crash_before_input") {
        return { id: "presenting.crash_before_input.recovering_handoff", to: "recovering_handoff" };
      }
      if (type === "adapter_incompatible") {
        return { id: "presenting.adapter_incompatible.recovering_handoff", to: "recovering_handoff" };
      }
      if (type === "cmd_authorized_stop") {
        return { id: "presenting.cmd_authorized_stop.stopping_handoff", to: "stopping_handoff" };
      }
      if (type === "cmd_cancel") {
        return { id: "presenting.cmd_cancel.stopping_handoff", to: "stopping_handoff" };
      }
      if (type === "run_fenced") {
        return { id: "presenting.run_fenced.stopping_handoff", to: "stopping_handoff" };
      }
      return null;
    case "executing":
      if (type === "adapter_turn_completed") {
        return { id: "executing.adapter_turn_completed.committing", to: "committing" };
      }
      if (type === "cmd_authorized_stop") {
        return { id: "executing.cmd_authorized_stop.stopping_handoff", to: "stopping_handoff" };
      }
      if (type === "cmd_cancel") {
        return { id: "executing.cmd_cancel.stopping_handoff", to: "stopping_handoff" };
      }
      if (type === "run_fenced") {
        return { id: "executing.run_fenced.stopping_handoff", to: "stopping_handoff" };
      }
      if (type === "adapter_turn_limit") {
        return { id: "executing.adapter_turn_limit.limit_hit", to: "limit_hit" };
      }
      if (type === "process_killed") {
        return { id: "executing.process_killed.recovering_handoff", to: "recovering_handoff" };
      }
      if (type === "heartbeat_lost") {
        return { id: "executing.heartbeat_lost.recovering_handoff", to: "recovering_handoff" };
      }
      if (type === "adapter_error") {
        return { id: "executing.adapter_error.recovering_handoff", to: "recovering_handoff" };
      }
      return null;
    case "committing":
      if (type === "turn_committed") {
        if (guard("end_or_max_steps")) return { id: "committing.turn_committed.idle_handoff", to: "idle_handoff" };
        if (guard("waiting")) return { id: "committing.turn_committed.awaiting_input_handoff", to: "awaiting_input_handoff" };
        if (guard("approval_required")) return { id: "committing.turn_committed.awaiting_approval_handoff", to: "awaiting_approval_handoff" };
        return { id: "committing.turn_committed.completed_handoff", to: "completed_handoff" };
      }
      if (type === "attempt_superseded") {
        return { id: "committing.attempt_superseded.attempt_superseded_exit", to: "attempt_superseded_exit" };
      }
      if (type === "commit_retry") {
        return { id: "committing.commit_retry.committing", to: "committing" };
      }
      if (type === "cmd_authorized_stop") {
        return { id: "committing.cmd_authorized_stop.stopping_handoff", to: "stopping_handoff" };
      }
      if (type === "cmd_cancel") {
        return { id: "committing.cmd_cancel.stopping_handoff", to: "stopping_handoff" };
      }
      if (type === "run_fenced") {
        return { id: "committing.run_fenced.stopping_handoff", to: "stopping_handoff" };
      }
      return null;
    case "limit_hit":
      if (type === "policy_wait_reset") {
        return { id: "limit_hit.policy_wait_reset.suspended_handoff", to: "suspended_handoff" };
      }
      if (type === "policy_failover_next_profile") {
        return { id: "limit_hit.policy_failover_next_profile.failover_handoff", to: "failover_handoff" };
      }
      if (type === "cmd_authorized_stop") {
        return { id: "limit_hit.cmd_authorized_stop.stopping_handoff", to: "stopping_handoff" };
      }
      if (type === "cmd_cancel") {
        return { id: "limit_hit.cmd_cancel.stopping_handoff", to: "stopping_handoff" };
      }
      if (type === "run_fenced") {
        return { id: "limit_hit.run_fenced.stopping_handoff", to: "stopping_handoff" };
      }
      return null;
    case "recovering_handoff":
      if (type === "attempt_replaced") {
        if (guard("journal_completed")) return { id: "recovering_handoff.attempt_replaced.committing", to: "committing" };
        if (guard("adopted_staged_or_rehydrated")) return { id: "recovering_handoff.attempt_replaced.binding_batch", to: "binding_batch" };
        return null;
      }
      if (type === "adapter_incompatible") {
        return { id: "recovering_handoff.adapter_incompatible.failover_handoff", to: "failover_handoff" };
      }
      if (type === "provider_down") {
        return { id: "recovering_handoff.provider_down.failover_handoff", to: "failover_handoff" };
      }
      if (type === "cmd_authorized_stop") {
        return { id: "recovering_handoff.cmd_authorized_stop.stopping_handoff", to: "stopping_handoff" };
      }
      if (type === "cmd_cancel") {
        return { id: "recovering_handoff.cmd_cancel.stopping_handoff", to: "stopping_handoff" };
      }
      if (type === "run_fenced") {
        return { id: "recovering_handoff.run_fenced.stopping_handoff", to: "stopping_handoff" };
      }
      if (type === "journal_limit") {
        if (guard("journal_matches")) return { id: "recovering_handoff.journal_limit.limit_hit", to: "limit_hit" };
        return null;
      }
      if (type === "recovery_exhausted") {
        return { id: "recovering_handoff.recovery_exhausted.failover_handoff", to: "failover_handoff" };
      }
      return null;
    default:
      return null;
  }
}
