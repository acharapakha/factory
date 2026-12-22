import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type Continuation,
  continuation,
  type LogicalTurnState,
  logicalTurnTransition,
  type RecoveryCapabilities,
  type RecoverySession,
  type RunFenceState,
  recoveryPlan,
  type TurnExecutionState,
  type TurnJournal,
  turnExecutionTransition,
} from "../src/index.ts";
import { accept, digest, F1, fence, T1, turn } from "./fixtures.ts";

const reserved: LogicalTurnState = { tag: "reserved", turn: T1, fence: F1 };
const started: TurnJournal = { status: "started", turn: T1 };
const completed: TurnJournal = { status: "completed", turn: T1 };
const missing: TurnJournal = { status: "missing" };

/** A new attempt of the run that held the turn, and a successor run of the same assignment. */
const sameRun = (native: RecoverySession["native"]): RecoverySession => ({ runId: F1.runId, native });
const successor = (native: RecoverySession["native"]): RecoverySession => ({
  runId: fence("r2", "att1", 1).runId,
  native,
});

/** An adapter that cannot resume a session from another run's harness home, and one that can. */
const noCrossRun: RecoveryCapabilities = { nativeResumeAcrossRuns: false };
const crossRun: RecoveryCapabilities = { nativeResumeAcrossRuns: true };

// Why: a crash before the journal completed, with the native session still there, must resume natively and keep
// the logical turn and its staged rows; abandoning it would lose the work and re-ask every staged request.
test("before the journal completes, a resumable session resumes natively and reuses the turn", () => {
  assert.deepEqual(recoveryPlan(started, sameRun("resumable"), reserved, noCrossRun), {
    ok: true,
    value: { action: "resume", continuation: "adopt_native_resume" },
  });
});

// Why: when the session is gone, or the provider changed (a successor on a fresh session), the turn cannot be
// continued; it must be abandoned so nothing of it is published and a fresh session reserves the next turn.
test("before the journal completes, a lost session or a changed provider rehydrates and abandons the turn", () => {
  for (const journal of [started, missing]) {
    assert.deepEqual(recoveryPlan(journal, sameRun("gone"), reserved, crossRun), {
      ok: true,
      value: { action: "rehydrate", continuation: "fresh_rehydration" },
    });
    assert.deepEqual(recoveryPlan(journal, successor("gone"), reserved, crossRun), {
      ok: true,
      value: { action: "rehydrate", continuation: "failover_fresh_session" },
    });
  }
});

// Why: a completed journal already holds the turn's result; the new attempt must return it and commit, never run
// the model again, whether or not the native session survived.
test("after the journal completes, a new attempt returns the stored result", () => {
  for (const native of ["resumable", "gone"] as const) {
    assert.deepEqual(recoveryPlan(completed, sameRun(native), reserved, noCrossRun), {
      ok: true,
      value: { action: "return", continuation: "adopt_completed_journal" },
    });
  }
});

// Why: recovery reads the stored disposition first; a committed row ends the question, so nothing is run, resumed
// or abandoned again, whatever the journal and session look like.
test("a committed row returns the stored disposition and plans nothing", () => {
  const committed: LogicalTurnState = { tag: "committed", turn: T1, fence: F1, digest: digest("a") };
  for (const journal of [started, completed, missing]) {
    for (const session of [sameRun("resumable"), successor("resumable")]) {
      assert.deepEqual(recoveryPlan(journal, session, committed, crossRun), {
        ok: true,
        value: { action: "committed" },
      });
    }
  }
});

// Why: a successor may take the reserved turn over only when its adapter can resume another run's native session;
// claude-like adapters cannot, so for them every recovery of a successor must start a fresh session.
test("only an adapter that resumes across runs lets a successor take the turn over", () => {
  for (const journal of [started, completed, missing]) {
    for (const session of [sameRun("resumable"), sameRun("gone"), successor("resumable"), successor("gone")]) {
      const plan = recoveryPlan(journal, session, reserved, noCrossRun);
      assert.notEqual(
        plan.ok && "continuation" in plan.value ? plan.value.continuation : null,
        "transfer_to_successor_native",
      );
    }
  }
  assert.deepEqual(recoveryPlan(started, successor("resumable"), reserved, crossRun), {
    ok: true,
    value: { action: "resume", continuation: "transfer_to_successor_native" },
  });
});

// Why: a journal of another logical turn says nothing about this one; planning from it could adopt a result that
// belongs to a different turn, so the plan must be refused.
test("a journal of another turn is refused", () => {
  const other: TurnJournal = { status: "completed", turn: turn(2) };
  assert.deepEqual(recoveryPlan(other, sameRun("resumable"), reserved, crossRun), {
    ok: false,
    error: { rejected: "journal_of_another_turn" },
  });
});

// Why: once runTurn's result is in history, or while the database is down at the checkpoint, the commit is an
// ordinary retried call: no new attempt and no fence bump, or a working turn would be superseded for nothing.
test("a commit that has not finished is retried under the same fence", () => {
  const committing: TurnExecutionState = { tag: "committing", turn: T1, fence: F1 };
  assert.deepEqual(accept(turnExecutionTransition, committing, { type: "commit_retry" }), {
    state: committing,
    effects: [{ type: "commit_turn", turn: T1, fence: F1 }],
  });
});

// Why: an abandoned row is final; recovery must not try to continue it, only rehydrate a fresh session that
// reserves the next turn, so a crash after the abandonment never revives the abandoned turn.
test("an abandoned row rehydrates without moving the row again", () => {
  const abandoned: LogicalTurnState = { tag: "abandoned", turn: T1, reason: "fresh_rehydration" };
  assert.deepEqual(recoveryPlan(started, sameRun("resumable"), abandoned, crossRun), {
    ok: true,
    value: { action: "rehydrate", continuation: null },
  });
});

/** The fence of the recovering run's new attempt, and of a successor run. */
const F2 = fence("r1", "att2", 2);
const S1 = fence("r2", "att1", 1);

/** Applies a continuation to the reserved row and returns the row it leaves. */
function continued(recovery: Continuation): LogicalTurnState {
  const event = continuation(reserved, recovery);
  if (!event.ok) throw new Error(`refused ${JSON.stringify(event.error)}`);
  return accept(logicalTurnTransition, reserved, event.value).state;
}

// Why: a native resume in a new attempt keeps the logical turn and records the new attempt on it, so only that
// attempt can commit the turn and its staged rows are adopted rather than asked again.
test("a native resume in the same run keeps the turn reserved under the new attempt", () => {
  assert.deepEqual(continued({ continuation: "adopt_native_resume", fence: F2 }), {
    tag: "reserved",
    turn: T1,
    fence: F2,
  });
});

// Why: after a recovery bump the old attempt's commit is superseded; the new attempt adopts the completed journal and
// must be able to commit the same turn under its own fence, while the old fence can no longer commit it.
test("a completed journal is adopted and committed under the new attempt's fence only", () => {
  const adopted = continued({ continuation: "adopt_completed_journal", fence: F2 });
  const current: RunFenceState = { tag: "live", fence: F2 };
  const byOld = accept(logicalTurnTransition, adopted, { type: "commit", fence: F1, current, digest: digest("a") });
  assert.deepEqual(byOld.state, adopted);
  const byNew = accept(logicalTurnTransition, adopted, { type: "commit", fence: F2, current, digest: digest("a") });
  assert.deepEqual(byNew.state, { tag: "committed", turn: T1, fence: F2, digest: digest("a") });
});

// Why: a fresh session in the same run cannot continue the turn; it must be abandoned so the next reservation takes
// the next sequence and its staged rows are never published.
test("a fresh rehydration in the same run abandons the turn", () => {
  assert.deepEqual(continued({ continuation: "fresh_rehydration" }), {
    tag: "abandoned",
    turn: T1,
    reason: "fresh_rehydration",
  });
});

// Why: a successor that resumes the assignment's native session takes the turn over; the row moves to the successor's
// fence, so the dead predecessor can no longer commit it.
test("a successor resuming the native session takes the turn over under its own fence", () => {
  assert.deepEqual(continued({ continuation: "transfer_to_successor_native", fence: S1 }), {
    tag: "reserved",
    turn: T1,
    fence: S1,
  });
});

// Why: a successor on a fresh session (failover, revocation, containment, binding removal) starts from a rehydration
// brief; the predecessor's turn must be abandoned, never carried into the new session.
test("a successor with a fresh session abandons the turn", () => {
  assert.deepEqual(continued({ continuation: "failover_fresh_session" }), {
    tag: "abandoned",
    turn: T1,
    reason: "failover_fresh_session",
  });
});

// Why: a stop or a cancel ends the turn with nothing published; a resume must reserve the next turn, never reuse it.
test("a stop or a cancel abandons the turn", () => {
  assert.deepEqual(continued({ continuation: "stop_or_cancel" }), {
    tag: "abandoned",
    turn: T1,
    reason: "stop_or_cancel",
  });
});

// Why: a committed or abandoned turn is final; no continuation may reuse, transfer or abandon it again.
test("a continuation of a final row is refused", () => {
  const rows: readonly LogicalTurnState[] = [
    { tag: "committed", turn: T1, fence: F1, digest: digest("a") },
    { tag: "abandoned", turn: T1, reason: "stop_or_cancel" },
  ];
  for (const row of rows) {
    assert.deepEqual(continuation(row, { continuation: "adopt_native_resume", fence: F2 }), {
      ok: false,
      error: { rejected: "turn_not_reserved" },
    });
  }
});

// Why: the fence names who takes the turn over; a same-run adoption needs a newer attempt of that run and a transfer
// needs another run, or a stale attempt or the dead predecessor could end up holding the turn.
test("a continuation whose fence does not fit it is refused", () => {
  const cases: readonly [Continuation, string][] = [
    [{ continuation: "adopt_native_resume", fence: F1 }, "not_a_new_attempt"],
    [{ continuation: "adopt_completed_journal", fence: S1 }, "not_a_new_attempt"],
    [{ continuation: "transfer_to_successor_native", fence: F2 }, "not_a_successor"],
  ];
  for (const [recovery, rejected] of cases) {
    assert.deepEqual(continuation(reserved, recovery), { ok: false, error: { rejected } });
  }
});
