import { describe, expect, it } from "bun:test";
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

describe("turn execution", () => {
  // Why: an owner stop, a cancel and a fence must interrupt a turn in every non-final substate, and the
  // interrupted turn's reservation must be abandoned (stop_or_cancel) so nothing of it is ever published.
  it("stop, cancel and fence end every non-final substate in stopping_handoff and abandon the turn", () => {
    for (const state of nonFinal) {
      for (const { event, interrupt } of interrupts) {
        const next: Accepted<TurnExecutionState> = accept(turnExecutionTransition, state, event);
        expect(next.state, `${state.tag} × ${event.type}`).toStrictEqual({
          tag: "stopping_handoff",
          ...base,
          interrupt,
        });
        expect(next.effects).toStrictEqual([{ type: "abandon_turn", turn: T1, reason: "stop_or_cancel" }]);
      }
    }
  });

  // Why: a turn runs the model only on a bound batch and checkpoints only after the adapter completed;
  // the effects are what make the workflow call session.runTurn and session.commitTurn.
  it("a bound batch is presented and run, and a completed turn is checkpointed", () => {
    const bound = accept(
      turnExecutionTransition,
      { tag: "binding_batch", ...base },
      { type: "batch_bound", batchId: BATCH },
    );
    expect(bound.effects).toStrictEqual([{ type: "run_turn", turn: T1, fence: F1, batchId: BATCH }]);
    const started = accept(turnExecutionTransition, bound.state, { type: "adapter_turn_started" });
    expect(started.state.tag).toBe("executing");
    const completed = accept(turnExecutionTransition, started.state, { type: "adapter_turn_completed" });
    expect(completed.state).toStrictEqual({ tag: "committing", ...base });
    expect(completed.effects).toStrictEqual([{ type: "commit_turn", turn: T1, fence: F1 }]);
  });

  // Why: the committed turn's outcome decides where the run goes next; a wrong handoff would leave the run
  // idle while it should wait for an answer or an approval.
  it("a committed turn hands off by its outcome", () => {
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
      expect(next.state.tag, outcome).toBe(tag);
    }
  });

  // Why: an empty inbox presents nothing, so the reserved turn must be abandoned (nothing_presented) whether the
  // run then waits on its objective or simply ends the turn.
  it("an empty inbox abandons the reserved turn, waiting only when the objective waits", () => {
    const binding: TurnExecutionState = { tag: "binding_batch", ...base };
    const waiting = accept(turnExecutionTransition, binding, { type: "inbox_empty", objectiveWaiting: true });
    const done = accept(turnExecutionTransition, binding, { type: "inbox_empty", objectiveWaiting: false });
    expect(waiting.state.tag).toBe("awaiting_input_handoff");
    expect(done.state.tag).toBe("abandoned_handoff");
    for (const next of [waiting, done])
      expect(next.effects).toStrictEqual([{ type: "abandon_turn", turn: T1, reason: "nothing_presented" }]);
  });

  // Why: a replacement attempt continues binding only when it adopted the turn or rehydrated; a fresh session after a
  // failover belongs to a successor run, so the sender is wrong and the event must be rejected, not silently restart.
  it("a replaced attempt binds again under its own fence, and only when it adopted or rehydrated", () => {
    const recovering: TurnExecutionState = { tag: "recovering_handoff", ...base, cause: "process_killed" };
    const f2 = fence("r1", "att2", 2);
    const t2 = turn(2);
    const resumed = accept(turnExecutionTransition, recovering, {
      type: "attempt_replaced",
      turn: t2,
      fence: f2,
      continuation: "fresh_rehydration",
    });
    expect(resumed.state).toStrictEqual({ tag: "binding_batch", turn: t2, fence: f2 });
    const refused = turnExecutionTransition(recovering, {
      type: "attempt_replaced",
      turn: t2,
      fence: f2,
      continuation: "failover_fresh_session",
    });
    expect(refused.ok ? "accepted" : refused.error.rejected).toBe("invalid_transition");
  });

  // Why: a completed journal already holds the turn's result; adopting it must go straight to the checkpoint under
  // the new fence, never back to binding a batch, or the model would run the same turn twice.
  it("a new attempt that adopts a completed journal checkpoints at once and never runs the model", () => {
    const recovering: TurnExecutionState = { tag: "recovering_handoff", ...base, cause: "process_killed" };
    const f2 = fence("r1", "att2", 2);
    const adopted = accept(turnExecutionTransition, recovering, {
      type: "attempt_replaced",
      turn: T1,
      fence: f2,
      continuation: "adopt_completed_journal",
    });
    expect(adopted.state).toStrictEqual({ tag: "committing", turn: T1, fence: f2 });
    expect(adopted.effects).toStrictEqual([{ type: "commit_turn", turn: T1, fence: f2 }]);
  });

  // Why: once the result is stored, or while the database is down at the checkpoint, the commit is an ordinary retried
  // call: no new attempt and no fence bump, or a working turn would be superseded for nothing.
  it("a commit that has not finished is retried under the same fence", () => {
    const committing: TurnExecutionState = { tag: "committing", turn: T1, fence: F1 };
    expect(accept(turnExecutionTransition, committing, { type: "commit_retry" })).toStrictEqual({
      state: committing,
      effects: [{ type: "commit_turn", turn: T1, fence: F1 }],
    });
  });

  // Why: the rejection path is shared by every machine; one event a state does not accept must come back as
  // invalid_transition with the state and event, never as a silent no-op.
  it("an event the substate does not accept is rejected", () => {
    const state: TurnExecutionState = { tag: "binding_batch", ...base };
    const event: TurnExecutionEvent = { type: "adapter_turn_completed" };
    expect(turnExecutionTransition(state, event)).toStrictEqual({
      ok: false,
      error: { rejected: "invalid_transition", state, event },
    });
  });
});
