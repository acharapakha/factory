// Recovery after a crash mid-turn: what a new attempt, or a successor run, does with the unfinished turn.
// Every input is a fact read under the new fence; the plan only names the continuation, the caller applies it.
import { err, ok, type Result, type RunId } from "@acharapakha/factory-kernel";
import type { LogicalTurnEvent, LogicalTurnState } from "./logical-turn.ts";
import type { RunFenceState } from "./run-fence.ts";
import type { FenceBumpReason, LogicalTurn } from "./types.ts";

/** The runner's journal of the unfinished turn: never written, written `started`, or renamed `completed`. */
export type TurnJournal =
  { readonly status: "missing" } | { readonly status: "started" | "completed"; readonly turn: LogicalTurn };

/** The run that recovers the turn, as control storage records it. */
export interface RecoveringRun {
  /** Its run fence, read under its lock. */
  readonly current: RunFenceState;
  /** Why that fence was last bumped: only a new attempt recovers; after a stop or a revocation the turn is abandoned. */
  readonly bump: FenceBumpReason;
  /** The run it replaces, from the successor link (`null`: none). The link only joins runs of one assignment. */
  readonly predecessorId: RunId | null;
}

/** The recovering run and what it finds of the turn's native session. */
export interface RecoverySession extends RecoveringRun {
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

/** Why a run may not take the turn over. */
type TakeoverRefusal = "not_a_new_attempt" | "not_a_successor";

export interface RecoveryRefused {
  readonly rejected: "journal_of_another_turn" | "completed_journal_of_another_run" | TakeoverRefusal;
}

type Reserved = Extract<LogicalTurnState, { tag: "reserved" }>;

function sameTurn(a: LogicalTurn, b: LogicalTurn): boolean {
  return a.projectId === b.projectId && a.assignmentId === b.assignmentId && a.logicalTurnSeq === b.logicalTurnSeq;
}

/** Whether the run is a new attempt of the run that holds the turn, its linked successor, or neither. */
function takeover(
  row: Reserved,
  { current, bump, predecessorId }: RecoveringRun,
): Result<"same" | "successor", { readonly rejected: TakeoverRefusal }> {
  const { fence } = current;
  if (current.tag !== "live" || bump !== "new_attempt") return err({ rejected: "not_a_new_attempt" });
  if (fence.runId !== row.fence.runId) {
    return predecessorId === row.fence.runId ? ok("successor") : err({ rejected: "not_a_successor" });
  }
  return fence.attemptId !== row.fence.attemptId && fence.generation > row.fence.generation
    ? ok("same")
    : err({ rejected: "not_a_new_attempt" });
}

/**
 * The recovery plan for one unfinished turn. The stored row is read first: a final row ends the question, whatever
 * the journal says. A new attempt of the same run adopts a completed journal, else resumes a live native session
 * (a journal never written is a crash before input, so the batch is presented again), else rehydrates. A successor
 * takes the turn over only when it can resume the native session and the adapter resumes across runs; otherwise it
 * starts fresh. If it could resume a turn whose journal is completed, the plan is refused: resuming would repeat
 * finished model work, and only a new attempt of the same run adopts a completed journal.
 */
export function recoveryPlan(
  journal: TurnJournal,
  session: RecoverySession,
  row: LogicalTurnState,
  caps: RecoveryCapabilities,
): Result<RecoveryPlan, RecoveryRefused> {
  if (row.tag === "committed") return ok({ action: "committed" });
  if (row.tag === "abandoned") return ok({ action: "rehydrate", continuation: null });
  if (journal.status !== "missing" && !sameTurn(journal.turn, row.turn)) {
    return err({ rejected: "journal_of_another_turn" });
  }
  const run = takeover(row, session);
  if (!run.ok) return run;
  const resumable = session.native === "resumable";
  if (run.value === "successor") {
    if (!resumable || !caps.nativeResumeAcrossRuns) {
      return ok({ action: "rehydrate", continuation: "failover_fresh_session" });
    }
    return journal.status === "completed"
      ? err({ rejected: "completed_journal_of_another_run" })
      : ok({ action: "resume", continuation: "transfer_to_successor_native" });
  }
  if (journal.status === "completed") return ok({ action: "return", continuation: "adopt_completed_journal" });
  return ok(
    resumable
      ? { action: "resume", continuation: "adopt_native_resume" }
      : { action: "rehydrate", continuation: "fresh_rehydration" },
  );
}

/** How an unfinished turn continues. The ones that keep the turn name the run that takes it over. */
export type Continuation =
  | {
      readonly continuation: "adopt_native_resume" | "adopt_completed_journal" | "transfer_to_successor_native";
      readonly run: RecoveringRun;
    }
  | { readonly continuation: "fresh_rehydration" | "failover_fresh_session" | "stop_or_cancel" };

export interface ContinuationRefused {
  readonly rejected: "turn_not_reserved" | TakeoverRefusal;
}

/**
 * The `logical_turn` event that applies a continuation to the turn's row. Only a reserved row continues, and the run
 * is checked again here, because its fence may have moved since the plan.
 */
export function continuation(
  row: LogicalTurnState,
  recovery: Continuation,
): Result<LogicalTurnEvent, ContinuationRefused> {
  if (row.tag !== "reserved") return err({ rejected: "turn_not_reserved" });
  if (!("run" in recovery)) return ok({ type: recovery.continuation });
  const run = takeover(row, recovery.run);
  if (!run.ok) return run;
  const transfer = recovery.continuation === "transfer_to_successor_native";
  if (transfer !== (run.value === "successor")) {
    return err({ rejected: transfer ? "not_a_successor" : "not_a_new_attempt" });
  }
  return ok({ type: recovery.continuation, fence: recovery.run.current.fence });
}
