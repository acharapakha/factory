// The scenario `fence-and-stop-every-turn-substate` (tooling/sim/scenarios) replayed on the typed machines: each
// instance gets the scenario's events in the scenario's order, and every guard is computed from real data instead
// of forced. The scenario is the acceptance sequence for this domain, so it is kept whole even where a step repeats
// a unit test; how the interpreter orders calls across machines is the workflow's to test.
import { describe, expect, it } from "bun:test";
import type { Result } from "@acharapakha/factory-contracts/kernel";
import {
  type LogicalTurnState,
  logicalTurnTransition,
  type RunFenceState,
  type RunState,
  runFenceTransition,
  runTransition,
  type TurnExecutionState,
  turnExecutionTransition,
} from "../src/index.ts";
import { accept, digest, F1, RUN, T1 } from "./fixtures.ts";

const live: RunFenceState = { tag: "live", fence: F1 };
const reserved: LogicalTurnState = { tag: "reserved", turn: T1, fence: F1 };
const binding: TurnExecutionState = { tag: "binding_batch", turn: T1, fence: F1 };
const inTurn: RunState = { tag: "in_turn", runId: RUN, turn: T1, attachActive: false };
const fenced = { type: "run_fenced", reason: "revoked" } as const;

/** Runs `events` through `transition` from `state`, returning each state reached. */
function trace<S, E>(
  transition: (state: S, event: E) => Result<{ state: S; effects: readonly unknown[] }, { rejected: string }>,
  state: S,
  events: readonly E[],
): readonly S[] {
  const states: S[] = [];
  let current = state;
  for (const event of events) {
    current = accept(transition, current, event).state;
    states.push(current);
  }
  return states;
}
const tags = (states: readonly { readonly tag: string }[]): readonly string[] => states.map((s) => s.tag);

describe("fence and stop every turn substate", () => {
  // Why: a revocation while the batch is being bound must stop the turn and the run, abandon the turn, and end
  // the run superseded once its successor starts.
  it("A: revocation while the batch is being bound", () => {
    expect(tags(trace(turnExecutionTransition, binding, [fenced]))).toStrictEqual(["stopping_handoff"]);
    expect(tags(trace(logicalTurnTransition, reserved, [{ type: "stop_or_cancel" }]))).toStrictEqual(["abandoned"]);
    const run = trace(runTransition, inTurn, [fenced, { type: "interrupt_confirmed" }, { type: "successor_started" }]);
    expect(tags(run)).toStrictEqual(["stopping", "stopped", "superseded"]);
  });

  // Why: containment while the batch is presented interrupts the turn like any other substate.
  it("B: containment while presenting", () => {
    const events = [
      { type: "batch_bound", batchId: "b2" },
      { type: "run_fenced", reason: "contained" },
    ] as const;
    expect(tags(trace(turnExecutionTransition, binding, events))).toStrictEqual(["presenting", "stopping_handoff"]);
  });

  // Why: when the checkpoint commits before the bump, the turn stays committed and the run takes the fence in its
  // next state; the late stop_or_cancel on the committed turn is rejected.
  it("C: the checkpoint commits first", () => {
    const turnEvents = [
      { type: "batch_bound", batchId: "b3" },
      { type: "adapter_turn_started" },
      { type: "adapter_turn_completed" },
      { type: "turn_committed", outcome: "continue" },
    ] as const;
    expect(tags(trace(turnExecutionTransition, binding, turnEvents))).toStrictEqual([
      "presenting",
      "executing",
      "committing",
      "idle_handoff",
    ]);
    const committed = accept(logicalTurnTransition, reserved, {
      type: "commit",
      fence: F1,
      current: live,
      digest: digest("c"),
    }).state;
    expect(committed.tag).toBe("committed");
    const run = trace(runTransition, inTurn, [{ type: "turn_committed", outcome: "continue" }, fenced]);
    expect(tags(run)).toStrictEqual(["idle", "stopped"]);
    expect(logicalTurnTransition(committed, { type: "stop_or_cancel" }).ok).toBe(false);
  });

  // Why: when the bump commits first, the checkpoint is refused under the old fence, and the turn is then
  // interrupted and abandoned; nothing of it commits.
  it("D: the bump commits first", () => {
    const bumped = accept(runFenceTransition, live, { type: "fence_revoke", reason: "revoked" }).state;
    const refused = accept(logicalTurnTransition, reserved, {
      type: "commit",
      fence: F1,
      current: bumped,
      digest: digest("d"),
    }).state;
    expect(refused.tag).toBe("reserved");
    expect(accept(logicalTurnTransition, refused, { type: "stop_or_cancel" }).state.tag).toBe("abandoned");
    const turnEvents = [
      { type: "batch_bound", batchId: "b4" },
      { type: "adapter_turn_started" },
      { type: "adapter_turn_completed" },
      fenced,
    ] as const;
    expect(tags(trace(turnExecutionTransition, binding, turnEvents))).toStrictEqual([
      "presenting",
      "executing",
      "committing",
      "stopping_handoff",
    ]);
    expect(tags(trace(runTransition, inTurn, [fenced, { type: "interrupt_confirmed" }]))).toStrictEqual([
      "stopping",
      "stopped",
    ]);
  });

  // Why: stop and cancel follow the same interrupt, even at a quota limit.
  it("E: an owner cancel at a quota limit", () => {
    const events = [
      { type: "batch_bound", batchId: "b5" },
      { type: "adapter_turn_started" },
      { type: "adapter_turn_limit" },
      { type: "cmd_cancel" },
    ] as const;
    expect(tags(trace(turnExecutionTransition, binding, events))).toStrictEqual([
      "presenting",
      "executing",
      "limit_hit",
      "stopping_handoff",
    ]);
  });
});
