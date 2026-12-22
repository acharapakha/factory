import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type Interrupt,
  type TurnExecutionEvent,
  type TurnExecutionState,
  type TurnOutcome,
  turnExecutionTransition,
} from "../src/index.ts";
import { type Accepted, accept, F1, fence, T1, turn } from "./fixtures.ts";

const base = { turn: T1, fence: F1 } as const;
const BATCH = "batch-1";

/** The six non-final substates, each with the data it carries. */
const nonFinal: readonly TurnExecutionState[] = [
  { tag: "binding_batch", ...base },
  { tag: "presenting", ...base, batchId: BATCH },
  { tag: "executing", ...base, batchId: BATCH },
  { tag: "committing", ...base },
  { tag: "limit_hit", ...base },
  { tag: "recovering_handoff", ...base, cause: "heartbeat_lost" },
];

const interrupts: readonly { readonly event: TurnExecutionEvent; readonly interrupt: Interrupt }[] = [
  { event: { type: "cmd_authorized_stop" }, interrupt: { kind: "stop" } },
  { event: { type: "cmd_cancel" }, interrupt: { kind: "cancel" } },
  { event: { type: "run_fenced", reason: "contained" }, interrupt: { kind: "fence", reason: "contained" } },
];

// Why: an owner stop, a cancel and a fence must interrupt a turn in every non-final substate, and the
// interrupted turn's reservation must be abandoned (stop_or_cancel) so nothing of it is ever published.
test("stop, cancel and fence end every non-final substate in stopping_handoff and abandon the turn", () => {
  for (const state of nonFinal) {
    for (const { event, interrupt } of interrupts) {
      const next: Accepted<TurnExecutionState> = accept(turnExecutionTransition, state, event);
      assert.deepEqual(next.state, { tag: "stopping_handoff", ...base, interrupt }, `${state.tag} × ${event.type}`);
      assert.deepEqual(next.effects, [{ type: "abandon_turn", turn: T1, reason: "stop_or_cancel" }]);
    }
  }
});

// Why: a turn runs the model only on a bound batch and checkpoints only after the adapter completed;
// the effects are what make the workflow call session.runTurn and session.commitTurn.
test("a bound batch is presented and run, and a completed turn is checkpointed", () => {
  const bound = accept(
    turnExecutionTransition,
    { tag: "binding_batch", ...base },
    { type: "batch_bound", batchId: BATCH },
  );
  assert.deepEqual(bound.effects, [{ type: "run_turn", turn: T1, fence: F1, batchId: BATCH }]);
  const started = accept(turnExecutionTransition, bound.state, { type: "adapter_turn_started" });
  assert.equal(started.state.tag, "executing");
  const completed = accept(turnExecutionTransition, started.state, { type: "adapter_turn_completed" });
  assert.deepEqual(completed.state, { tag: "committing", ...base });
  assert.deepEqual(completed.effects, [{ type: "commit_turn", turn: T1, fence: F1 }]);
});

// Why: the committed turn's outcome decides where the run goes next; a wrong handoff would leave the run
// idle while it should wait for an answer or an approval.
test("a committed turn hands off by its outcome", () => {
  const expected: readonly [TurnOutcome, TurnExecutionState["tag"]][] = [
    ["continue", "idle_handoff"],
    ["waiting_for", "awaiting_input_handoff"],
    ["approval_requested", "awaiting_approval_handoff"],
    ["result", "completed_handoff"],
  ];
  for (const [outcome, tag] of expected) {
    const state: TurnExecutionState = { tag: "committing", ...base };
    const next: Accepted<TurnExecutionState> = accept(turnExecutionTransition, state, {
      type: "turn_committed",
      outcome,
    });
    assert.equal(next.state.tag, tag, outcome);
  }
});

// Why: an empty inbox presents nothing, so the reserved turn must be abandoned (nothing_presented) whether the
// run then waits on its objective or simply ends the turn.
test("an empty inbox abandons the reserved turn, waiting only when the objective waits", () => {
  const binding: TurnExecutionState = { tag: "binding_batch", ...base };
  const waiting = accept(turnExecutionTransition, binding, { type: "inbox_empty", objectiveWaiting: true });
  const done = accept(turnExecutionTransition, binding, { type: "inbox_empty", objectiveWaiting: false });
  assert.equal(waiting.state.tag, "awaiting_input_handoff");
  assert.equal(done.state.tag, "abandoned_handoff");
  for (const next of [waiting, done])
    assert.deepEqual(next.effects, [{ type: "abandon_turn", turn: T1, reason: "nothing_presented" }]);
});

// Why: a replacement attempt continues binding only when it adopted the turn or rehydrated; a fresh session after a
// failover belongs to a successor run, so the sender is wrong and the event must be rejected, not silently restart.
test("a replaced attempt binds again under its own fence, and only when it adopted or rehydrated", () => {
  const recovering: TurnExecutionState = { tag: "recovering_handoff", ...base, cause: "process_killed" };
  const f2 = fence("r1", "att2", 2);
  const t2 = turn(2);
  const resumed = accept(turnExecutionTransition, recovering, {
    type: "attempt_replaced",
    turn: t2,
    fence: f2,
    continuation: "fresh_rehydration",
  });
  assert.deepEqual(resumed.state, { tag: "binding_batch", turn: t2, fence: f2 });
  const refused = turnExecutionTransition(recovering, {
    type: "attempt_replaced",
    turn: t2,
    fence: f2,
    continuation: "failover_fresh_session",
  });
  assert.equal(refused.ok ? "accepted" : refused.error.rejected, "invalid_transition");
});

// Why: a completed journal already holds the turn's result; adopting it must go straight to the checkpoint under
// the new fence, never back to binding a batch, or the model would run the same turn twice.
test("a new attempt that adopts a completed journal checkpoints at once and never runs the model", () => {
  const recovering: TurnExecutionState = { tag: "recovering_handoff", ...base, cause: "process_killed" };
  const f2 = fence("r1", "att2", 2);
  const adopted = accept(turnExecutionTransition, recovering, {
    type: "attempt_replaced",
    turn: T1,
    fence: f2,
    continuation: "adopt_completed_journal",
  });
  assert.deepEqual(adopted.state, { tag: "committing", turn: T1, fence: f2 });
  assert.deepEqual(adopted.effects, [{ type: "commit_turn", turn: T1, fence: f2 }]);
});

// Why: once the result is stored, or while the database is down at the checkpoint, the commit is an ordinary retried
// call: no new attempt and no fence bump, or a working turn would be superseded for nothing.
test("a commit that has not finished is retried under the same fence", () => {
  const committing: TurnExecutionState = { tag: "committing", turn: T1, fence: F1 };
  assert.deepEqual(accept(turnExecutionTransition, committing, { type: "commit_retry" }), {
    state: committing,
    effects: [{ type: "commit_turn", turn: T1, fence: F1 }],
  });
});

// Why: the rejection path is shared by every machine; one event a state does not accept must come back as
// invalid_transition with the state and event, never as a silent no-op.
test("an event the substate does not accept is rejected", () => {
  const state: TurnExecutionState = { tag: "binding_batch", ...base };
  const event: TurnExecutionEvent = { type: "adapter_turn_completed" };
  assert.deepEqual(turnExecutionTransition(state, event), {
    ok: false,
    error: { rejected: "invalid_transition", state, event },
  });
});
