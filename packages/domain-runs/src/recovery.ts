// Recovery after a crash mid-turn: what a new attempt, or a successor run, does with the unfinished turn.
// Every input is a fact read under the new fence; the plan only names the continuation, the caller applies it.
import { err, ok, type Result, type RunId } from "@acharapakha/factory-kernel";
import type { LogicalTurnEvent, LogicalTurnState } from "./logical-turn.ts";
import type { Fence, LogicalTurn } from "./types.ts";

/** The runner's journal of the unfinished turn: never written, written `started`, or renamed `completed`. */
export type TurnJournal =
  | { readonly status: "missing" }
  | { readonly status: "started" | "completed"; readonly turn: LogicalTurn };

/** The run that recovers and what it finds of the turn's native session. */
export interface RecoverySession {
  /** The run that holds the turn's row is recovering itself; any other run of the assignment is a successor. */
  readonly runId: RunId;
  /** Whether the recovering runtime can resume the turn's native session. */
  readonly native: "resumable" | "gone";
}

/** The runtime capabilities recovery reads. */
export interface RecoveryCapabilities {
  /** The adapter resumes a native session a previous run of the assignment left in the shared home. */
  readonly nativeResumeAcrossRuns: boolean;
}

/**
 * What recovery does, with the logical-turn event it applies to the row (`null`: the row is already final).
 * `committed`: the row is committed, so its stored disposition is the answer and nothing runs again.
 * `return`: the journal holds the turn's result; a new attempt returns it and commits, with no model work.
 * `resume`: the native session continues the reserved turn; its staged rows are adopted.
 * `rehydrate`: a fresh session reserves the next turn; the unfinished one is abandoned with its staged rows.
 */
export type RecoveryPlan =
  | { readonly action: "committed" }
  | { readonly action: "return"; readonly continuation: "adopt_completed_journal" }
  | { readonly action: "resume"; readonly continuation: "adopt_native_resume" | "transfer_to_successor_native" }
  | { readonly action: "rehydrate"; readonly continuation: "fresh_rehydration" | "failover_fresh_session" | null };

export interface RecoveryRefused {
  readonly rejected: "journal_of_another_turn";
}

function sameTurn(a: LogicalTurn, b: LogicalTurn): boolean {
  return a.projectId === b.projectId && a.assignmentId === b.assignmentId && a.logicalTurnSeq === b.logicalTurnSeq;
}

/**
 * The recovery plan for one unfinished turn. The stored row is read first: a committed row ends the question.
 * A new attempt of the same run adopts a completed journal, resumes a live native session only when the journal
 * shows the turn started, and otherwise rehydrates. A successor takes the turn over only when it can resume the
 * native session and the adapter resumes across runs; otherwise it starts fresh. A completed journal is never
 * adopted across runs.
 */
export function recoveryPlan(
  journal: TurnJournal,
  session: RecoverySession,
  row: LogicalTurnState,
  caps: RecoveryCapabilities,
): Result<RecoveryPlan, RecoveryRefused> {
  if (journal.status !== "missing" && !sameTurn(journal.turn, row.turn)) {
    return err({ rejected: "journal_of_another_turn" });
  }
  if (row.tag === "committed") return ok({ action: "committed" });
  if (row.tag === "abandoned") return ok({ action: "rehydrate", continuation: null });
  const resumable = session.native === "resumable";
  if (session.runId !== row.fence.runId) {
    return ok(
      resumable && caps.nativeResumeAcrossRuns
        ? { action: "resume", continuation: "transfer_to_successor_native" }
        : { action: "rehydrate", continuation: "failover_fresh_session" },
    );
  }
  if (journal.status === "completed") return ok({ action: "return", continuation: "adopt_completed_journal" });
  // A missing journal means the turn never reached the runner, so a live session holds nothing of it to resume.
  if (journal.status === "started" && resumable) return ok({ action: "resume", continuation: "adopt_native_resume" });
  return ok({ action: "rehydrate", continuation: "fresh_rehydration" });
}

/**
 * How an unfinished turn continues. The ones that keep the turn carry the fence that takes it over: a new attempt
 * of the same run, or the successor run.
 */
export type Continuation =
  | {
      readonly continuation: "adopt_native_resume" | "adopt_completed_journal" | "transfer_to_successor_native";
      readonly fence: Fence;
    }
  | { readonly continuation: "fresh_rehydration" | "failover_fresh_session" | "stop_or_cancel" };

export interface ContinuationRefused {
  readonly rejected: "turn_not_reserved" | "not_a_new_attempt" | "not_a_successor";
}

/**
 * The `logical_turn` event that applies a continuation to the turn's row. Only a reserved row continues. A same-run
 * adoption needs a newer attempt of the run recorded on the row; a transfer needs another run's fence.
 */
export function continuation(
  row: LogicalTurnState,
  recovery: Continuation,
): Result<LogicalTurnEvent, ContinuationRefused> {
  if (row.tag !== "reserved") return err({ rejected: "turn_not_reserved" });
  switch (recovery.continuation) {
    case "adopt_native_resume":
    case "adopt_completed_journal": {
      const { fence } = recovery;
      const newer = fence.runId === row.fence.runId && fence.generation > row.fence.generation;
      return newer ? ok({ type: recovery.continuation, fence }) : err({ rejected: "not_a_new_attempt" });
    }
    case "transfer_to_successor_native": {
      const { fence } = recovery;
      return fence.runId === row.fence.runId
        ? err({ rejected: "not_a_successor" })
        : ok({ type: recovery.continuation, fence });
    }
    default:
      return ok({ type: recovery.continuation });
  }
}
