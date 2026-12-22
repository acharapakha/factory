// What the work machines ask their interpreter to do. Each effect is data; the workflow runs it and
// sends the result back as an event. The union is closed: a new effect is a change here.

import {
  type CheckInAnsweredSignal,
  type CheckInGateSignal,
  type CheckInQuestionRequest,
  type Id,
  type Instant,
  validateAssignmentId,
  validateId,
  validateItemId,
  validateProjectId,
} from "@acharapakha/factory-contracts";
import type { AssignmentId, ItemId, ProjectId, RunId } from "@acharapakha/factory-contracts/kernel";

/** The identity of an intake record: one source object seen through one connector, in one project. */
export interface IntakeRecordRef {
  readonly projectId: ProjectId;
  readonly sourceConnectorId: Id;
  readonly sourceObjectId: Id;
}

/** One traversal of a stage by an item; a rework edge back into the stage starts a new one. */
export interface TraversalRef {
  readonly itemId: ItemId;
  readonly stageId: Id;
  readonly traversalSeq: number;
}

/** Why intake holds a record instead of admitting it. */
export type HoldReason = "publication_barrier" | "blockers_open" | "project_suspended" | "invalid_override";

/** What a resumed waiter continues with: the updated criteria and the inputs the linked item produced. */
export interface LinkedResume {
  readonly criteriaRef: Id;
  readonly inputRefs: readonly Id[];
}

/**
 * The typed outcome a waiting item receives when the item it waits on ends, with what each kind carries.
 * `signal` is also the waiting task's event type.
 */
export type LinkedOutcomeSignal =
  | ({ readonly signal: "linked_resumed" } & LinkedResume)
  | { readonly signal: "linked_superseded"; readonly supersededBy: readonly ItemId[] }
  | { readonly signal: "linked_ended_unresolved" };

/** A fact the interpreter records beside the transition itself. */
export type WorkFact =
  | {
      readonly fact: "intake_dismissed";
      readonly record: IntakeRecordRef;
      readonly reason: "source_not_in_trigger" | "source_withdrawn";
    }
  | { readonly fact: "intake_held"; readonly record: IntakeRecordRef; readonly reason: HoldReason }
  | {
      readonly fact: "item_admitted";
      readonly record: IntakeRecordRef;
      readonly itemId: ItemId;
      readonly itemManifestRef: Id;
      readonly pinnedRuntimeRef: Id;
    }
  | { readonly fact: "version_set_advanced"; readonly traversal: TraversalRef; readonly runtimeDigest: string }
  | { readonly fact: "plan_rejected"; readonly traversal: TraversalRef; readonly reason: PlanRejection }
  | { readonly fact: "revocation_not_affecting"; readonly traversal: TraversalRef; readonly digests: readonly string[] }
  | { readonly fact: "wait_for_edge"; readonly assignmentId: AssignmentId; readonly resourceRef: Id };

/** Why a stage plan was refused. */
export type PlanRejection = "over_max_tasks" | "cyclic";

/** One gate, keyed by project, item and trigger. Item-only causes may have no subject assignment. */
export type CheckInScope = Readonly<Omit<CheckInAnsweredSignal, "decisionRef"> & { assignmentId?: AssignmentId }>;

export function isCheckInScope(scope: CheckInScope): boolean {
  return (
    scope != null &&
    validateProjectId(scope.projectId) &&
    validateItemId(scope.itemId) &&
    validateId(scope.triggerId) &&
    (scope.assignmentId === undefined || validateAssignmentId(scope.assignmentId))
  );
}

export function checkInGateEffect(
  { projectId, assignmentId, triggerId }: CheckInScope,
  disposition:
    | { readonly variant: "withdraw" }
    | Pick<Extract<CheckInGateSignal, { variant: "release" }>, "variant" | "advice">,
): readonly WorkEffect[] {
  return assignmentId === undefined
    ? []
    : [{ kind: "check_in_gate", gate: { ...disposition, projectId, assignmentId, triggerId } }];
}

export type WorkEffect =
  // Activities.
  | { readonly kind: "select_admission"; readonly record: IntakeRecordRef }
  | { readonly kind: "assess_checkin"; readonly record: IntakeRecordRef; readonly reason: "depth_exceeded" }
  | { readonly kind: "select_stage_runtime"; readonly traversal: TraversalRef }
  | { readonly kind: "fence_traversal_runs"; readonly traversal: TraversalRef }
  | { readonly kind: "create_assignments"; readonly traversal: TraversalRef; readonly taskIds: readonly Id[] }
  | { readonly kind: "request_gates"; readonly traversal: TraversalRef }
  | { readonly kind: "void_approvals"; readonly itemId: ItemId; readonly reason: "item_cancelled" }
  | { readonly kind: "admit_linked"; readonly proposal: FollowUpProposal; readonly decisionRef: Id }
  // Rule W: entering a wait gives back the turn slot and every run lease.
  | { readonly kind: "release_turn_slot"; readonly assignmentId: AssignmentId }
  | { readonly kind: "release_run_leases"; readonly assignmentId: AssignmentId }
  | {
      readonly kind: "hold_leases_for_verification";
      readonly assignmentId: AssignmentId;
      readonly runId: RunId;
      readonly stepId: Id;
    }
  | {
      readonly kind: "release_verification_leases";
      readonly assignmentId: AssignmentId;
      readonly stepId: Id;
      readonly reason: "verification_done" | "task_cancelled";
    }
  // Children and sibling machines.
  | { readonly kind: "cancel_task"; readonly assignmentId: AssignmentId }
  | { readonly kind: "cancel_run"; readonly runId: RunId }
  | { readonly kind: "cancel_human_step"; readonly stepId: Id }
  | {
      readonly kind: "item_event";
      readonly itemId: ItemId;
      readonly event: "runtime_unavailable" | "checkin_stop" | "human_pause";
    }
  | ({ readonly kind: "signal_waiter"; readonly waiter: ItemId; readonly source: ItemId } & LinkedOutcomeSignal)
  // Check-in gates.
  | { readonly kind: "check_in_gate"; readonly gate: CheckInGateSignal }
  | { readonly kind: "check_in_question"; readonly question: CheckInQuestionRequest }
  | { readonly kind: "request_check_in_assessment" | "cancel_check_in_assessment"; readonly scope: CheckInScope }
  | { readonly kind: "arm_check_in_cutoff"; readonly scope: CheckInScope; readonly collectUntil: Instant }
  // Timers.
  | { readonly kind: "start_observe_window"; readonly itemId: ItemId }
  // Facts.
  | { readonly kind: "record_fact"; readonly fact: WorkFact };

/** A follow-up an outcome proposes; it starts only when the owner accepts it. */
export interface FollowUpProposal {
  readonly sourceItemId: ItemId;
  readonly workTypeId: Id;
  readonly reasonRef: Id;
}
