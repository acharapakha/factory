// generated from machines/run.machine.json by `sim gen`; do not edit

export const RUN_STATES = [
  "requested",
  "provisioning",
  "suspended",
  "idle",
  "failed",
  "in_turn",
  "awaiting_approval",
  "awaiting_input",
  "recovering",
  "stopping",
  "stopped",
  "cancelled",
  "superseded",
  "attached",
  "completed",
  "admitting",
] as const;
export const RUN_FINAL = [
  "completed",
  "failed",
  "superseded",
  "cancelled",
] as const;
export const RUN_EVENTS = [
  "slots_granted",
  "binding_exhausted",
  "sandbox_ready",
  "auth_isolation_unsupported",
  "provision_failed",
  "turn_limit",
  "turn_committed",
  "turn_lost",
  "stop_authorized",
  "run_cancelled",
  "attempt_started",
  "recovery_exhausted",
  "interrupt_confirmed",
  "resume_explicit",
  "approval_resolved",
  "approval_expired",
  "input_available",
  "ask_no_answer",
  "quota_reset",
  "failover_decided",
  "attach_interactive",
  "attach_released",
  "task_result_submitted",
  "successor_started",
  "admit_requested",
  "turn_reserved",
  "turn_abandoned",
  "run_fenced",
] as const;
export const RUN_GUARDS = [
  "approval_requested",
  "waiting_for",
  "attach_active",
  "provider_eligible",
  "is_stop",
  "retained_turn",
  "needs_provisioning",
  "input_available_not_paused",
  "reservation_matches",
  "owner_input",
  "journal_limit_confirmed",
] as const;

export type RunTag = (typeof RUN_STATES)[number];
export type RunEventType = (typeof RUN_EVENTS)[number];
export type RunGuard = (typeof RUN_GUARDS)[number];
export type RunTransitionId =
  | "requested.slots_granted.provisioning"
  | "requested.binding_exhausted.suspended"
  | "requested.provision_failed.failed"
  | "provisioning.sandbox_ready.idle"
  | "provisioning.auth_isolation_unsupported.failed"
  | "provisioning.provision_failed.failed"
  | "in_turn.turn_limit.suspended"
  | "in_turn.turn_committed.awaiting_approval"
  | "in_turn.turn_committed.awaiting_input"
  | "in_turn.turn_committed.attached"
  | "in_turn.turn_committed.idle"
  | "in_turn.turn_lost.recovering"
  | "in_turn.stop_authorized.stopping"
  | "in_turn.run_cancelled.stopping"
  | "recovering.attempt_started.in_turn"
  | "recovering.recovery_exhausted.failed"
  | "stopping.interrupt_confirmed.stopped"
  | "stopping.interrupt_confirmed.cancelled"
  | "stopped.resume_explicit.idle"
  | "stopped.stop_authorized.stopped"
  | "awaiting_approval.approval_resolved.idle"
  | "awaiting_approval.approval_expired.idle"
  | "awaiting_input.input_available.idle"
  | "awaiting_input.ask_no_answer.idle"
  | "suspended.quota_reset.admitting"
  | "suspended.quota_reset.requested"
  | "suspended.quota_reset.idle"
  | "suspended.failover_decided.superseded"
  | "idle.attach_interactive.attached"
  | "attached.attach_released.idle"
  | "idle.task_result_submitted.completed"
  | "idle.successor_started.superseded"
  | "idle.stop_authorized.stopped"
  | "awaiting_input.stop_authorized.stopped"
  | "awaiting_approval.stop_authorized.stopped"
  | "suspended.stop_authorized.stopped"
  | "stopped.run_cancelled.cancelled"
  | "idle.run_cancelled.cancelled"
  | "awaiting_input.run_cancelled.cancelled"
  | "awaiting_approval.run_cancelled.cancelled"
  | "suspended.run_cancelled.cancelled"
  | "requested.stop_authorized.stopped"
  | "provisioning.stop_authorized.stopped"
  | "recovering.stop_authorized.stopped"
  | "attached.stop_authorized.stopped"
  | "requested.run_cancelled.cancelled"
  | "provisioning.run_cancelled.cancelled"
  | "recovering.run_cancelled.cancelled"
  | "attached.run_cancelled.cancelled"
  | "idle.admit_requested.admitting"
  | "admitting.turn_reserved.in_turn"
  | "admitting.binding_exhausted.suspended"
  | "admitting.failover_decided.superseded"
  | "admitting.provision_failed.failed"
  | "admitting.auth_isolation_unsupported.failed"
  | "admitting.stop_authorized.stopped"
  | "admitting.run_cancelled.cancelled"
  | "attached.admit_requested.admitting"
  | "in_turn.attach_interactive.in_turn"
  | "in_turn.turn_abandoned.awaiting_input"
  | "in_turn.turn_abandoned.attached"
  | "in_turn.turn_abandoned.idle"
  | "recovering.failover_decided.superseded"
  | "stopped.resume_explicit.stopped"
  | "in_turn.run_fenced.stopping"
  | "requested.run_fenced.stopped"
  | "provisioning.run_fenced.stopped"
  | "admitting.run_fenced.stopped"
  | "idle.run_fenced.stopped"
  | "awaiting_input.run_fenced.stopped"
  | "awaiting_approval.run_fenced.stopped"
  | "suspended.run_fenced.stopped"
  | "recovering.run_fenced.stopped"
  | "attached.run_fenced.stopped"
  | "stopped.run_fenced.stopped"
  | "stopping.successor_started.superseded"
  | "stopped.successor_started.superseded"
  | "stopping.stop_authorized.stopping"
  | "stopping.run_cancelled.stopping"
  | "stopping.run_fenced.stopping"
  | "admitting.attach_released.admitting"
  | "in_turn.attach_released.in_turn"
  | "recovering.attach_released.recovering"
  | "idle.binding_exhausted.suspended"
  | "recovering.turn_limit.suspended";

export const RUN_INITIAL = "requested" satisfies RunTag;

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
export function runStep(
  tag: RunTag,
  type: RunEventType,
  guard: (g: RunGuard) => boolean,
): { id: RunTransitionId; to: RunTag } | null {
  switch (tag) {
    case "requested":
      if (type === "slots_granted") {
        return { id: "requested.slots_granted.provisioning", to: "provisioning" };
      }
      if (type === "binding_exhausted") {
        return { id: "requested.binding_exhausted.suspended", to: "suspended" };
      }
      if (type === "provision_failed") {
        return { id: "requested.provision_failed.failed", to: "failed" };
      }
      if (type === "stop_authorized") {
        return { id: "requested.stop_authorized.stopped", to: "stopped" };
      }
      if (type === "run_cancelled") {
        return { id: "requested.run_cancelled.cancelled", to: "cancelled" };
      }
      if (type === "run_fenced") {
        return { id: "requested.run_fenced.stopped", to: "stopped" };
      }
      return null;
    case "provisioning":
      if (type === "sandbox_ready") {
        return { id: "provisioning.sandbox_ready.idle", to: "idle" };
      }
      if (type === "auth_isolation_unsupported") {
        return { id: "provisioning.auth_isolation_unsupported.failed", to: "failed" };
      }
      if (type === "provision_failed") {
        return { id: "provisioning.provision_failed.failed", to: "failed" };
      }
      if (type === "stop_authorized") {
        return { id: "provisioning.stop_authorized.stopped", to: "stopped" };
      }
      if (type === "run_cancelled") {
        return { id: "provisioning.run_cancelled.cancelled", to: "cancelled" };
      }
      if (type === "run_fenced") {
        return { id: "provisioning.run_fenced.stopped", to: "stopped" };
      }
      return null;
    case "in_turn":
      if (type === "turn_limit") {
        return { id: "in_turn.turn_limit.suspended", to: "suspended" };
      }
      if (type === "turn_committed") {
        if (guard("approval_requested")) return { id: "in_turn.turn_committed.awaiting_approval", to: "awaiting_approval" };
        if (guard("waiting_for")) return { id: "in_turn.turn_committed.awaiting_input", to: "awaiting_input" };
        if (guard("attach_active")) return { id: "in_turn.turn_committed.attached", to: "attached" };
        return { id: "in_turn.turn_committed.idle", to: "idle" };
      }
      if (type === "turn_lost") {
        return { id: "in_turn.turn_lost.recovering", to: "recovering" };
      }
      if (type === "stop_authorized") {
        return { id: "in_turn.stop_authorized.stopping", to: "stopping" };
      }
      if (type === "run_cancelled") {
        return { id: "in_turn.run_cancelled.stopping", to: "stopping" };
      }
      if (type === "attach_interactive") {
        return { id: "in_turn.attach_interactive.in_turn", to: "in_turn" };
      }
      if (type === "turn_abandoned") {
        if (guard("waiting_for")) return { id: "in_turn.turn_abandoned.awaiting_input", to: "awaiting_input" };
        if (guard("attach_active")) return { id: "in_turn.turn_abandoned.attached", to: "attached" };
        return { id: "in_turn.turn_abandoned.idle", to: "idle" };
      }
      if (type === "run_fenced") {
        return { id: "in_turn.run_fenced.stopping", to: "stopping" };
      }
      if (type === "attach_released") {
        return { id: "in_turn.attach_released.in_turn", to: "in_turn" };
      }
      return null;
    case "recovering":
      if (type === "attempt_started") {
        if (guard("provider_eligible")) return { id: "recovering.attempt_started.in_turn", to: "in_turn" };
        return null;
      }
      if (type === "recovery_exhausted") {
        return { id: "recovering.recovery_exhausted.failed", to: "failed" };
      }
      if (type === "stop_authorized") {
        return { id: "recovering.stop_authorized.stopped", to: "stopped" };
      }
      if (type === "run_cancelled") {
        return { id: "recovering.run_cancelled.cancelled", to: "cancelled" };
      }
      if (type === "failover_decided") {
        return { id: "recovering.failover_decided.superseded", to: "superseded" };
      }
      if (type === "run_fenced") {
        return { id: "recovering.run_fenced.stopped", to: "stopped" };
      }
      if (type === "attach_released") {
        return { id: "recovering.attach_released.recovering", to: "recovering" };
      }
      if (type === "turn_limit") {
        if (guard("journal_limit_confirmed")) return { id: "recovering.turn_limit.suspended", to: "suspended" };
        return null;
      }
      return null;
    case "stopping":
      if (type === "interrupt_confirmed") {
        if (guard("is_stop")) return { id: "stopping.interrupt_confirmed.stopped", to: "stopped" };
        return { id: "stopping.interrupt_confirmed.cancelled", to: "cancelled" };
      }
      if (type === "successor_started") {
        return { id: "stopping.successor_started.superseded", to: "superseded" };
      }
      if (type === "stop_authorized") {
        return { id: "stopping.stop_authorized.stopping", to: "stopping" };
      }
      if (type === "run_cancelled") {
        return { id: "stopping.run_cancelled.stopping", to: "stopping" };
      }
      if (type === "run_fenced") {
        return { id: "stopping.run_fenced.stopping", to: "stopping" };
      }
      return null;
    case "stopped":
      if (type === "resume_explicit") {
        if (guard("provider_eligible")) return { id: "stopped.resume_explicit.idle", to: "idle" };
        return { id: "stopped.resume_explicit.stopped", to: "stopped" };
      }
      if (type === "stop_authorized") {
        return { id: "stopped.stop_authorized.stopped", to: "stopped" };
      }
      if (type === "run_cancelled") {
        return { id: "stopped.run_cancelled.cancelled", to: "cancelled" };
      }
      if (type === "run_fenced") {
        return { id: "stopped.run_fenced.stopped", to: "stopped" };
      }
      if (type === "successor_started") {
        return { id: "stopped.successor_started.superseded", to: "superseded" };
      }
      return null;
    case "awaiting_approval":
      if (type === "approval_resolved") {
        return { id: "awaiting_approval.approval_resolved.idle", to: "idle" };
      }
      if (type === "approval_expired") {
        return { id: "awaiting_approval.approval_expired.idle", to: "idle" };
      }
      if (type === "stop_authorized") {
        return { id: "awaiting_approval.stop_authorized.stopped", to: "stopped" };
      }
      if (type === "run_cancelled") {
        return { id: "awaiting_approval.run_cancelled.cancelled", to: "cancelled" };
      }
      if (type === "run_fenced") {
        return { id: "awaiting_approval.run_fenced.stopped", to: "stopped" };
      }
      return null;
    case "awaiting_input":
      if (type === "input_available") {
        return { id: "awaiting_input.input_available.idle", to: "idle" };
      }
      if (type === "ask_no_answer") {
        return { id: "awaiting_input.ask_no_answer.idle", to: "idle" };
      }
      if (type === "stop_authorized") {
        return { id: "awaiting_input.stop_authorized.stopped", to: "stopped" };
      }
      if (type === "run_cancelled") {
        return { id: "awaiting_input.run_cancelled.cancelled", to: "cancelled" };
      }
      if (type === "run_fenced") {
        return { id: "awaiting_input.run_fenced.stopped", to: "stopped" };
      }
      return null;
    case "suspended":
      if (type === "quota_reset") {
        if (guard("retained_turn")) return { id: "suspended.quota_reset.admitting", to: "admitting" };
        if (guard("needs_provisioning")) return { id: "suspended.quota_reset.requested", to: "requested" };
        return { id: "suspended.quota_reset.idle", to: "idle" };
      }
      if (type === "failover_decided") {
        return { id: "suspended.failover_decided.superseded", to: "superseded" };
      }
      if (type === "stop_authorized") {
        return { id: "suspended.stop_authorized.stopped", to: "stopped" };
      }
      if (type === "run_cancelled") {
        return { id: "suspended.run_cancelled.cancelled", to: "cancelled" };
      }
      if (type === "run_fenced") {
        return { id: "suspended.run_fenced.stopped", to: "stopped" };
      }
      return null;
    case "idle":
      if (type === "attach_interactive") {
        return { id: "idle.attach_interactive.attached", to: "attached" };
      }
      if (type === "task_result_submitted") {
        return { id: "idle.task_result_submitted.completed", to: "completed" };
      }
      if (type === "successor_started") {
        return { id: "idle.successor_started.superseded", to: "superseded" };
      }
      if (type === "stop_authorized") {
        return { id: "idle.stop_authorized.stopped", to: "stopped" };
      }
      if (type === "run_cancelled") {
        return { id: "idle.run_cancelled.cancelled", to: "cancelled" };
      }
      if (type === "admit_requested") {
        if (guard("input_available_not_paused")) return { id: "idle.admit_requested.admitting", to: "admitting" };
        return null;
      }
      if (type === "run_fenced") {
        return { id: "idle.run_fenced.stopped", to: "stopped" };
      }
      if (type === "binding_exhausted") {
        return { id: "idle.binding_exhausted.suspended", to: "suspended" };
      }
      return null;
    case "attached":
      if (type === "attach_released") {
        return { id: "attached.attach_released.idle", to: "idle" };
      }
      if (type === "stop_authorized") {
        return { id: "attached.stop_authorized.stopped", to: "stopped" };
      }
      if (type === "run_cancelled") {
        return { id: "attached.run_cancelled.cancelled", to: "cancelled" };
      }
      if (type === "admit_requested") {
        if (guard("owner_input")) return { id: "attached.admit_requested.admitting", to: "admitting" };
        return null;
      }
      if (type === "run_fenced") {
        return { id: "attached.run_fenced.stopped", to: "stopped" };
      }
      return null;
    case "admitting":
      if (type === "turn_reserved") {
        if (guard("reservation_matches")) return { id: "admitting.turn_reserved.in_turn", to: "in_turn" };
        return null;
      }
      if (type === "binding_exhausted") {
        return { id: "admitting.binding_exhausted.suspended", to: "suspended" };
      }
      if (type === "failover_decided") {
        return { id: "admitting.failover_decided.superseded", to: "superseded" };
      }
      if (type === "provision_failed") {
        return { id: "admitting.provision_failed.failed", to: "failed" };
      }
      if (type === "auth_isolation_unsupported") {
        return { id: "admitting.auth_isolation_unsupported.failed", to: "failed" };
      }
      if (type === "stop_authorized") {
        return { id: "admitting.stop_authorized.stopped", to: "stopped" };
      }
      if (type === "run_cancelled") {
        return { id: "admitting.run_cancelled.cancelled", to: "cancelled" };
      }
      if (type === "run_fenced") {
        return { id: "admitting.run_fenced.stopped", to: "stopped" };
      }
      if (type === "attach_released") {
        return { id: "admitting.attach_released.admitting", to: "admitting" };
      }
      return null;
    default:
      return null;
  }
}
