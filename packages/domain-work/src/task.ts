// The task (assignment) machine: one role's piece of work inside a traversal. Machine file:
// machines/task.machine.json; the transition table is generated from it.

import type { Id, LeaseDeniedSignal } from "@acharapakha/factory-contracts";
import type { AssignmentId, ItemId, RunId, Transition } from "@acharapakha/factory-kernel";
import type { LinkedResume, WorkEffect } from "./effects.ts";
import { type Builder, type InvalidTransition, machine, type Next } from "./machine.ts";
import {
  type EventOf,
  type FromOf,
  type TaskGuard,
  type TaskTransitionId,
  type ToOf,
  taskStep,
} from "./machines/task.generated.ts";

/** Fields of every state in which the task has a run. */
interface WithRun {
  readonly assignmentId: AssignmentId;
  readonly runId: RunId;
}

export type TaskState =
  | { readonly tag: "pending"; readonly assignmentId: AssignmentId }
  /**
   * `runId` is the run a wait left, which the next start may reuse; null before the first run.
   * `linkedResume` is what a resumed linked item hands the next run; null on any other way in.
   * `leaseDenial` tells the next run why a queued lease was denied. Other entries clear it.
   */
  | {
      readonly tag: "ready";
      readonly assignmentId: AssignmentId;
      readonly runId: RunId | null;
      readonly linkedResume: LinkedResume | null;
      readonly leaseDenial: { readonly resourceRef: Id; readonly reasonCode: LeaseDeniedSignal["reasonCode"] } | null;
    }
  | ({ readonly tag: "running" } & WithRun)
  | ({ readonly tag: "waiting_capacity" } & WithRun)
  | ({ readonly tag: "waiting_lease"; readonly resourceRef: Id } & WithRun)
  | ({ readonly tag: "waiting_answer"; readonly askRef: Id } & WithRun)
  | ({ readonly tag: "waiting_approval"; readonly approvalRef: Id } & WithRun)
  | ({ readonly tag: "waiting_human_step"; readonly stepId: Id; readonly verificationHold: boolean } & WithRun)
  | ({ readonly tag: "waiting_linked_item"; readonly linkedItemId: ItemId } & WithRun)
  | ({ readonly tag: "waiting_quota" } & WithRun)
  | ({ readonly tag: "waiting_credential" } & WithRun)
  | { readonly tag: "done"; readonly assignmentId: AssignmentId; readonly outcome: TaskOutcome }
  | { readonly tag: "failed"; readonly assignmentId: AssignmentId; readonly reason: TaskFailure }
  | { readonly tag: "cancelled"; readonly assignmentId: AssignmentId };

export type TaskOutcome =
  | { readonly variant: "accepted"; readonly resultRef: Id }
  | { readonly variant: "superseded"; readonly by: readonly ItemId[] };

export type TaskFailure = "failed_after_retries" | "linked_unresolved";

export type TaskEvent =
  | { readonly type: "deps_satisfied" }
  | { readonly type: "run_started"; readonly runId: RunId }
  | { readonly type: "slot_unavailable" }
  | { readonly type: "lease_queued"; readonly resourceRef: Id }
  | { readonly type: "ask_sent"; readonly askRef: Id }
  | { readonly type: "approval_opened"; readonly approvalRef: Id }
  /** `verificationHold`: the stage declares this step a bounded verification hold, which keeps the leases. */
  | { readonly type: "human_step_opened"; readonly stepId: Id; readonly verificationHold: boolean }
  | { readonly type: "spawn_edge_taken"; readonly linkedItemId: ItemId }
  | { readonly type: "binding_exhausted" }
  | { readonly type: "no_credential" }
  | { readonly type: "slots_granted" }
  | { readonly type: "lease_granted" }
  | { readonly type: "lease_denied"; readonly reasonCode: LeaseDeniedSignal["reasonCode"] }
  | { readonly type: "answer" }
  | { readonly type: "no_answer" }
  | { readonly type: "approved" }
  | { readonly type: "denied" }
  | { readonly type: "expired" }
  | { readonly type: "human_step_done" }
  | { readonly type: "human_step_cancelled" }
  | ({ readonly type: "linked_resumed" } & LinkedResume)
  | { readonly type: "quota_reset" }
  | { readonly type: "failover_decided" }
  | { readonly type: "credential_provided" }
  | { readonly type: "result_accepted"; readonly resultRef: Id }
  | { readonly type: "failed_after_retries" }
  | { readonly type: "task_cancelled" }
  | { readonly type: "linked_superseded"; readonly by: readonly ItemId[] }
  | { readonly type: "linked_ended_unresolved" };

type Build<K extends TaskTransitionId> = Builder<TaskState, TaskEvent, WorkEffect, FromOf<K>, EventOf<K>, ToOf<K>>;
type Waiting = Exclude<Extract<TaskState, WithRun>, { readonly tag: "running" }>;

/** Entering a wait releases the turn slot and either releases or transfers run leases. */
function wait<S extends Waiting>(state: S): Next<S, WorkEffect> {
  const slot: WorkEffect = { kind: "release_turn_slot", assignmentId: state.assignmentId };
  const leases: WorkEffect =
    state.tag === "waiting_human_step" && state.verificationHold === true
      ? {
          kind: "hold_leases_for_verification",
          assignmentId: state.assignmentId,
          runId: state.runId,
          stepId: state.stepId,
        }
      : { kind: "release_run_leases", assignmentId: state.assignmentId };
  return { state, effects: [slot, leases] };
}

function releaseVerification(
  s: Extract<TaskState, { tag: "waiting_human_step" }>,
  reason: Extract<WorkEffect, { kind: "release_verification_leases" }>["reason"],
): readonly WorkEffect[] {
  return s.verificationHold === true
    ? [{ kind: "release_verification_leases", assignmentId: s.assignmentId, stepId: s.stepId, reason }]
    : [];
}

/** Leaving a wait: back to ready, keeping the run for the next start. */
const resume = (s: WithRun): Next<Extract<TaskState, { tag: "ready" }>, WorkEffect> => ({
  state: { tag: "ready", ...at(s), linkedResume: null, leaseDenial: null },
  effects: [],
});

/** Cancel reaches the task's run and its open human step. */
function cancel(s: Exclude<TaskState, { tag: "done" | "failed" | "cancelled" }>) {
  const effects: WorkEffect[] = [];
  if (s.tag !== "pending" && s.runId !== null) effects.push({ kind: "cancel_run", runId: s.runId });
  if (s.tag === "waiting_human_step") {
    effects.push({ kind: "cancel_human_step", stepId: s.stepId }, ...releaseVerification(s, "task_cancelled"));
  }
  return { state: { tag: "cancelled", assignmentId: s.assignmentId }, effects } as const;
}

const at = (s: WithRun): WithRun => ({ assignmentId: s.assignmentId, runId: s.runId });

const build: { [K in TaskTransitionId]: Build<K> } = {
  "pending.deps_satisfied.ready": (s) => ({
    state: { tag: "ready", assignmentId: s.assignmentId, runId: null, linkedResume: null, leaseDenial: null },
    effects: [],
  }),
  "ready.run_started.running": (s, e) => ({
    state: { tag: "running", assignmentId: s.assignmentId, runId: e.runId },
    effects: [],
  }),
  "running.slot_unavailable.waiting_capacity": (s) => wait({ tag: "waiting_capacity", ...at(s) }),
  "running.lease_queued.waiting_lease": (s, e) => {
    const next = wait({ tag: "waiting_lease", ...at(s), resourceRef: e.resourceRef });
    // The wait-for edge, so a cycle through leases and item links can be found.
    const edge: WorkEffect = {
      kind: "record_fact",
      fact: { fact: "wait_for_edge", assignmentId: s.assignmentId, resourceRef: e.resourceRef },
    };
    return { state: next.state, effects: [...next.effects, edge] };
  },
  "running.ask_sent.waiting_answer": (s, e) => wait({ tag: "waiting_answer", ...at(s), askRef: e.askRef }),
  "running.approval_opened.waiting_approval": (s, e) =>
    wait({ tag: "waiting_approval", ...at(s), approvalRef: e.approvalRef }),
  "running.human_step_opened.waiting_human_step": (s, e) =>
    wait({ tag: "waiting_human_step", ...at(s), stepId: e.stepId, verificationHold: e.verificationHold === true }),
  "running.spawn_edge_taken.waiting_linked_item": (s, e) =>
    wait({ tag: "waiting_linked_item", ...at(s), linkedItemId: e.linkedItemId }),
  "running.binding_exhausted.waiting_quota": (s) => wait({ tag: "waiting_quota", ...at(s) }),
  "running.no_credential.waiting_credential": (s) => wait({ tag: "waiting_credential", ...at(s) }),
  "waiting_capacity.slots_granted.ready": resume,
  "waiting_lease.lease_granted.ready": resume,
  "waiting_lease.lease_denied.ready": (s, e) => ({
    state: {
      tag: "ready",
      ...at(s),
      linkedResume: null,
      leaseDenial: { resourceRef: s.resourceRef, reasonCode: e.reasonCode },
    },
    effects: [],
  }),
  "waiting_answer.answer.ready": resume,
  "waiting_answer.no_answer.ready": resume,
  "waiting_approval.approved.ready": resume,
  "waiting_approval.denied.ready": resume,
  "waiting_approval.expired.ready": resume,
  "waiting_human_step.human_step_done.ready": (s) => ({
    ...resume(s),
    effects: releaseVerification(s, "verification_done"),
  }),
  "waiting_human_step.human_step_cancelled.ready": (s) => ({
    ...resume(s),
    effects: releaseVerification(s, "verification_done"),
  }),
  "waiting_linked_item.linked_resumed.ready": (s, e) => ({
    state: {
      tag: "ready",
      ...at(s),
      linkedResume: { criteriaRef: e.criteriaRef, inputRefs: e.inputRefs },
      leaseDenial: null,
    },
    effects: [],
  }),
  "waiting_quota.quota_reset.ready": resume,
  "waiting_quota.failover_decided.ready": resume,
  "waiting_credential.credential_provided.ready": resume,
  "waiting_credential.human_step_done.ready": resume,
  "running.result_accepted.done": (s, e) => ({
    state: { tag: "done", assignmentId: s.assignmentId, outcome: { variant: "accepted", resultRef: e.resultRef } },
    effects: [],
  }),
  "running.failed_after_retries.failed": (s) => ({
    state: { tag: "failed", assignmentId: s.assignmentId, reason: "failed_after_retries" },
    effects: [],
  }),
  "pending.task_cancelled.cancelled": cancel,
  "ready.task_cancelled.cancelled": cancel,
  "running.task_cancelled.cancelled": cancel,
  "waiting_capacity.task_cancelled.cancelled": cancel,
  "waiting_lease.task_cancelled.cancelled": cancel,
  "waiting_answer.task_cancelled.cancelled": cancel,
  "waiting_approval.task_cancelled.cancelled": cancel,
  "waiting_human_step.task_cancelled.cancelled": cancel,
  "waiting_linked_item.task_cancelled.cancelled": cancel,
  "waiting_quota.task_cancelled.cancelled": cancel,
  "waiting_credential.task_cancelled.cancelled": cancel,
  "waiting_linked_item.linked_superseded.done": (s, e) => ({
    state: { tag: "done", assignmentId: s.assignmentId, outcome: { variant: "superseded", by: e.by } },
    effects: [],
  }),
  "waiting_linked_item.linked_ended_unresolved.failed": (s) => ({
    state: { tag: "failed", assignmentId: s.assignmentId, reason: "linked_unresolved" },
    effects: [],
  }),
};

/** The task machine has no guards; the empty table still fixes the state and event types. */
const guards: Record<TaskGuard, (s: TaskState, e: TaskEvent) => boolean> = {};

export const taskTransition: Transition<TaskState, TaskEvent, WorkEffect, InvalidTransition> = machine(
  taskStep,
  guards,
  build,
);
