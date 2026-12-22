// Values shared by the run machines. Wire shapes (Fence, LogicalTurn) come from contracts.
import type { Fence, Id, LogicalTurn } from "@acharapakha/factory-contracts";
import type { RunId } from "@acharapakha/factory-contracts/kernel";

export type { Fence, LogicalTurn };

export function sameAssignment(a: LogicalTurn, b: LogicalTurn): boolean {
  return a.projectId === b.projectId && a.assignmentId === b.assignmentId;
}

export function sameTurn(a: LogicalTurn, b: LogicalTurn): boolean {
  return sameAssignment(a, b) && a.logicalTurnSeq === b.logicalTurnSeq;
}

/** Why a fence was bumped without a recovery: the run receives `run_fenced` with this reason. */
export type FenceReason = "revoked" | "contained" | "binding_removed";

/** A parent-level interrupt of a run: an authorized stop, a cancel, or a fence bump that is not a recovery. */
export type Interrupt =
  { readonly kind: "stop" } | { readonly kind: "cancel" } | { readonly kind: "fence"; readonly reason: FenceReason };

/** How a turn ended, as its runner reports it: carry on, wait for input, wait for an approval, or the task result. */
export type TurnOutcome = "continue" | "waiting_for" | "approval_requested" | "result";

/** Why a reserved logical turn was abandoned (its `logical_turn` event). */
export type AbandonReason = "fresh_rehydration" | "failover_fresh_session" | "stop_or_cancel" | "nothing_presented";

/**
 * What the machines ask their interpreter to do, as data. The workflow (or control activity) executes each
 * and feeds the result back as an event.
 */
export type RunsEffect =
  /** Give the run's turn slot back (`scheduling.release`): every exit from a slot-holding run state. */
  | { readonly type: "release_turn_slot"; readonly runId: RunId }
  /** Withdraw the run's pending slot request: it was interrupted before a slot was granted. */
  | { readonly type: "withdraw_slot_request"; readonly runId: RunId }
  /** Pass the run's interrupt to the turn sub-machine running inside `in_turn`. */
  | { readonly type: "interrupt_turn"; readonly runId: RunId; readonly interrupt: Interrupt }
  /** Release interactive attach when the run leaves a state with active control. */
  | { readonly type: "release_attach"; readonly runId: RunId }
  /** A cancel closes the run's open waits: approvals go voided, asks go cancelled. */
  | { readonly type: "close_open_waits"; readonly runId: RunId }
  /** Request a successor run by role: a resume found the provider no longer eligible. */
  | { readonly type: "request_successor"; readonly runId: RunId }
  /** Present the bound batch and run the model (`session.runTurn`). */
  | { readonly type: "run_turn"; readonly turn: LogicalTurn; readonly fence: Fence; readonly batchId: Id }
  /** Checkpoint the finished turn (`session.commitTurn`). */
  | { readonly type: "commit_turn"; readonly turn: LogicalTurn; readonly fence: Fence }
  /** Move the reserved logical turn to `abandoned` (`session.abandonTurn`). */
  | { readonly type: "abandon_turn"; readonly turn: LogicalTurn; readonly reason: AbandonReason }
  /** Record that policy refused one delivery of the batch; the turn goes on. */
  | { readonly type: "record_delivery_refused"; readonly turn: LogicalTurn; readonly deliveryId: Id; readonly rule: Id }
  /** A commit was refused under a fence that is not current: the command answers `attempt_superseded`. */
  | { readonly type: "record_commit_refused"; readonly turn: LogicalTurn; readonly reason: "attempt_superseded" }
  /** The run's fence moved to a new generation. */
  | { readonly type: "record_fence_bump"; readonly fence: Fence; readonly reason: FenceBumpReason };

/** Why a run fence was bumped. */
export type FenceBumpReason = "new_attempt" | "stop" | FenceReason | "successor";
