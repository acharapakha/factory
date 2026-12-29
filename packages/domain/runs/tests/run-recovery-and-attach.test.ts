import { describe, expect, it } from "bun:test";
import {
  type RunEvent,
  type RunState,
  runTransition,
  type TurnExecutionState,
  turnExecutionTransition,
} from "../src/index.ts";
import { type Accepted, accept, F1, fence, RUN, T1, turn } from "./fixtures.ts";

const requested: RunState = { tag: "requested", runId: RUN };
const idle: RunState = { tag: "idle", runId: RUN };
const active: RunState = { tag: "in_turn", runId: RUN, turn: T1, attachActive: true };
const recovering: RunState = { ...active, tag: "recovering" };
const lost: TurnExecutionState = { tag: "recovering_handoff", turn: T1, fence: F1, cause: "process_killed" };
const releaseSlot = { type: "release_turn_slot", runId: RUN };
const releaseAttach = { type: "release_attach", runId: RUN };

describe("run recovery and attach", () => {
  // Why: the parent must follow the same replacement reservation as the sub-machine, or later cleanup targets the old turn.
  it("fresh recovery installs the replacement sequence in both reducers", () => {
    const loss = accept(runTransition, active, { type: "turn_lost" });
    expect(loss).toStrictEqual({ state: recovering, effects: [] });
    const replacement = turn(2);
    const next = accept(runTransition, loss.state, {
      type: "attempt_started",
      providerEligible: true,
      turn: replacement,
    });
    const sub = accept(turnExecutionTransition, lost, {
      type: "attempt_replaced",
      turn: replacement,
      fence: fence("r1", "att2", 2),
      continuation: "fresh_rehydration",
    });
    expect(next).toStrictEqual({ state: { ...active, turn: sub.state.turn }, effects: [] });
    expect(sub.state.turn).toStrictEqual(replacement);
  });

  // Why: an adoption can never retarget the checkpoint to a different sequence, and rehydration must advance it.
  it("turn replacement rejects a changed adopted sequence or a reused fresh sequence", () => {
    for (const [continuation, replacement] of [
      ["adopt_native_resume", turn(2)],
      ["adopt_completed_journal", turn(2)],
      ["fresh_rehydration", T1],
    ] as const) {
      const event = {
        type: "attempt_replaced",
        turn: replacement,
        fence: fence("r1", "att2", 2),
        continuation,
      } as const;
      expect(turnExecutionTransition(lost, event)).toStrictEqual({
        ok: false,
        error: { rejected: "invalid_transition", state: lost, event },
      });
    }
  });

  // Why: quota reset must resume the correct admission path, and re-exhaustion must retain the reserved turn.
  it("quota reset returns to provisioning, idle, or admission for the retained turn", () => {
    for (const [state, expected] of [
      [requested, requested],
      [idle, idle],
    ] as const) {
      const blocked = accept(runTransition, state, { type: "binding_exhausted" });
      expect(accept(runTransition, blocked.state, { type: "quota_reset" }).state).toStrictEqual(expected);
    }
    const blocked = accept(runTransition, active, { type: "turn_limit" });
    expect<unknown>(blocked.effects).toStrictEqual([releaseSlot, releaseAttach]);
    const admitting = accept(runTransition, blocked.state, { type: "quota_reset" }).state;
    expect(admitting).toStrictEqual({ tag: "admitting", runId: RUN, turn: T1, attachActive: false });
    if (runTransition(admitting, { type: "turn_reserved", turn: turn(2) }).ok !== false) expect.unreachable();
    expect(accept(runTransition, admitting, { type: "turn_reserved", turn: T1 }).state).toStrictEqual({
      ...active,
      attachActive: false,
    });
    expect(accept(runTransition, admitting, { type: "binding_exhausted" }).state).toStrictEqual(blocked.state);
  });

  // Why: interruption during a reset or while blocked must abandon once if a reservation exists and withdraw admission.
  it("stop, cancel and fence clean up suspended and admitting reservations", () => {
    const blocked = accept(runTransition, active, { type: "turn_limit" }).state;
    const empty = accept(runTransition, requested, { type: "binding_exhausted" }).state;
    const reset = accept(runTransition, blocked, { type: "quota_reset" }).state;
    const events: readonly RunEvent[] = [
      { type: "stop_authorized" },
      { type: "run_cancelled" },
      { type: "run_fenced", reason: "revoked" },
    ];
    for (const state of [blocked, reset, empty]) {
      for (const event of events) {
        const next = accept(runTransition, state, event);
        const cleanup = next.effects.filter((effect) => effect.type === "abandon_turn");
        expect(cleanup).toStrictEqual(
          state === empty ? [] : [{ type: "abandon_turn", turn: T1, reason: "stop_or_cancel" }],
        );
        expect(next.state.tag).toBe(event.type === "run_cancelled" ? "cancelled" : "stopped");
        expect(next.effects.filter((effect) => effect.type === "withdraw_slot_request").length).toBe(
          state === reset ? 1 : 0,
        );
      }
    }
  });

  // Why: failover after re-exhaustion and bounded recovery must release the predecessor's reservation before replacement.
  it("failover and recovery exhaustion abandon a retained turn without reopening the run", () => {
    const blocked = accept(runTransition, active, { type: "turn_limit" }).state;
    const reset = accept(runTransition, blocked, { type: "quota_reset" }).state;
    const reblocked = accept(runTransition, reset, { type: "binding_exhausted" }).state;
    const empty = accept(runTransition, idle, { type: "binding_exhausted" }).state;
    const abandon = { type: "abandon_turn", turn: T1, reason: "failover_fresh_session" };
    for (const [state, event, expected] of [
      [reblocked, { type: "failover_decided" }, { state: { tag: "superseded", runId: RUN }, effects: [abandon] }],
      [empty, { type: "failover_decided" }, { state: { tag: "superseded", runId: RUN }, effects: [] }],
      [
        recovering,
        { type: "failover_decided" },
        { state: { tag: "superseded", runId: RUN }, effects: [abandon, releaseSlot, releaseAttach] },
      ],
      [
        recovering,
        { type: "recovery_exhausted" },
        {
          state: { tag: "failed", runId: RUN, reason: "recovery_exhausted" },
          effects: [abandon, releaseSlot, releaseAttach],
        },
      ],
    ] as const) {
      const finished = accept(runTransition, state, event);
      expect<unknown>(finished).toStrictEqual(expected);
      if (runTransition(finished.state, event).ok !== false) expect.unreachable();
    }
    if (accept(turnExecutionTransition, lost, { type: "recovery_exhausted" }).state.tag !== "failover_handoff")
      expect.unreachable();
  });

  // Why: releasing control during admission, execution or recovery clears only attach state and cannot free a slot.
  it("attach release clears control once while retaining admission, execution and recovery data", () => {
    const attached: RunState = { tag: "attached", runId: RUN };
    const admitting = accept(runTransition, attached, {
      type: "admit_requested",
      inputAvailable: true,
      paused: true,
      ownerInput: true,
    }).state;
    for (const state of [admitting, active, recovering]) {
      const release = { type: "attach_released" } as const;
      const next = accept(runTransition, state, release);
      expect<unknown>(next).toStrictEqual({ state: { ...state, attachActive: false }, effects: [releaseAttach] });
      expect(accept(runTransition, next.state, release).effects).toStrictEqual([]);
      const resumed: RunState =
        state === admitting
          ? accept(runTransition, next.state, { type: "turn_reserved", turn: T1 }).state
          : state === recovering
            ? accept(runTransition, next.state, { type: "attempt_started", providerEligible: true, turn: T1 }).state
            : next.state;
      if (accept(runTransition, resumed, { type: "turn_committed", outcome: "continue" }).state.tag !== "idle")
        expect.unreachable();
    }
  });

  // Why: a run can preempt interactive control at a wait or interrupt without emitting a second release at cleanup.
  it("run-initiated waits and interrupts each release active control once", () => {
    for (const [event, target] of [
      [{ type: "turn_committed", outcome: "waiting_for" }, "awaiting_input"],
      [{ type: "turn_committed", outcome: "approval_requested" }, "awaiting_approval"],
      [{ type: "stop_authorized" }, "stopping"],
      [{ type: "run_cancelled" }, "stopping"],
      [{ type: "run_fenced", reason: "revoked" }, "stopping"],
    ] as const) {
      const next: Accepted<RunState> = accept(runTransition, active, event);
      if (next.state.tag !== target) expect.unreachable();
      expect<unknown>(next.effects.filter((effect) => effect.type === "release_attach")).toStrictEqual([releaseAttach]);
      if (next.state.tag === "stopping")
        expect(
          accept(runTransition, next.state, { type: "interrupt_confirmed" }).effects.some(
            (effect) => effect.type === "release_attach",
          ),
        ).toBe(false);
    }
  });

  // Why: only a limit recovered from the journal of the lost turn can suspend its recovering parent.
  it("a confirmed journal limit suspends recovery for the same turn and releases capacity", () => {
    if (runTransition(recovering, { type: "turn_limit" }).ok !== false) expect.unreachable();
    if (turnExecutionTransition(lost, { type: "journal_limit", turn: turn(2), fence: F1 }).ok !== false)
      expect.unreachable();
    const limited = accept(turnExecutionTransition, lost, { type: "journal_limit", turn: T1, fence: F1 });
    if (limited.state.tag !== "limit_hit") expect.unreachable();
    expect(limited.effects).toStrictEqual([]);
    const handoff = accept(turnExecutionTransition, limited.state, { type: "policy_wait_reset" }).state;
    if (handoff.tag !== "suspended_handoff") expect.unreachable();
    if (
      runTransition(recovering, { type: "turn_limit", handoff: { tag: "suspended_handoff", turn: T1, fence: F1 } })
        .ok !== false
    )
      expect.unreachable();
    const blocked = accept(runTransition, recovering, { type: "turn_limit", handoff });
    expect<unknown>(blocked.effects).toStrictEqual([releaseSlot, releaseAttach]);
    expect(accept(runTransition, blocked.state, { type: "quota_reset" }).state).toStrictEqual({
      tag: "admitting",
      runId: RUN,
      turn: T1,
      attachActive: false,
    });
  });
});
