import assert from "node:assert/strict";
import { test } from "node:test";
import { isDeepStrictEqual } from "node:util";
import {
  holdsTurnSlot,
  type Interrupt,
  type RunEvent,
  type RunState,
  type RunsEffect,
  runTransition,
} from "../src/index.ts";
import { type Accepted, accept, RUN, T1 } from "./fixtures.ts";

const at = <T extends RunState["tag"]>(tag: T) => ({ tag, runId: RUN });

/** The twelve non-final run states, each with the data it carries. */
const nonFinal: readonly RunState[] = [
  at("requested"),
  at("provisioning"),
  { ...at("suspended"), provisioned: true },
  at("idle"),
  { tag: "in_turn", runId: RUN, turn: T1, attachActive: false },
  at("awaiting_approval"),
  at("awaiting_input"),
  { tag: "recovering", runId: RUN, turn: T1, attachActive: false },
  { tag: "stopping", runId: RUN, interrupt: { kind: "stop" } },
  at("stopped"),
  at("attached"),
  { tag: "admitting", runId: RUN, attachActive: false },
];

const stop: RunEvent = { type: "stop_authorized" };
const cancel: RunEvent = { type: "run_cancelled" };
const fenced: RunEvent = { type: "run_fenced", reason: "revoked" };
const stopI: Interrupt = { kind: "stop" };
const cancelI: Interrupt = { kind: "cancel" };
const fenceI: Interrupt = { kind: "fence", reason: "revoked" };

// Expected targets, written from the design's owner-command table (stop, cancel, fence).
const expected: { readonly [T in (typeof nonFinal)[number]["tag"]]?: readonly [RunState, RunState, RunState] } = {
  requested: [at("stopped"), at("cancelled"), at("stopped")],
  provisioning: [at("stopped"), at("cancelled"), at("stopped")],
  recovering: [at("stopped"), at("cancelled"), at("stopped")],
  admitting: [at("stopped"), at("cancelled"), at("stopped")],
  idle: [at("stopped"), at("cancelled"), at("stopped")],
  awaiting_input: [at("stopped"), at("cancelled"), at("stopped")],
  awaiting_approval: [at("stopped"), at("cancelled"), at("stopped")],
  suspended: [at("stopped"), at("cancelled"), at("stopped")],
  attached: [at("stopped"), at("cancelled"), at("stopped")],
  in_turn: [
    { tag: "stopping", runId: RUN, interrupt: stopI },
    { tag: "stopping", runId: RUN, interrupt: cancelI },
    { tag: "stopping", runId: RUN, interrupt: fenceI },
  ],
  stopping: [
    { tag: "stopping", runId: RUN, interrupt: stopI },
    { tag: "stopping", runId: RUN, interrupt: cancelI },
    { tag: "stopping", runId: RUN, interrupt: fenceI },
  ],
  stopped: [at("stopped"), at("cancelled"), at("stopped")],
};

// Why: an owner stop or cancel, and a fence bump, must never be answered with invalid_transition in any
// non-final run state; each must land where the owner-command table says.
test("stop, cancel and fence are accepted in all twelve non-final run states", () => {
  for (const state of nonFinal) {
    const targets = expected[state.tag];
    assert.ok(targets, state.tag);
    [stop, cancel, fenced].forEach((event, i) => {
      const next: Accepted<RunState> = accept(runTransition, state, event);
      assert.deepEqual(next.state, targets[i], `${state.tag} × ${event.type}`);
    });
  }
});

// Why: the turn slot is held only in provisioning, admitting, in_turn, recovering and stopping, and every exit
// from those states gives it back; a missed release starves other runs, a spurious one double-frees.
test("the turn slot is held only in the slot-holding states and released on every exit from them", () => {
  assert.deepEqual(nonFinal.map((s) => s.tag).filter(holdsTurnSlot), [
    "provisioning",
    "in_turn",
    "recovering",
    "stopping",
    "admitting",
  ]);
  const release: RunsEffect = { type: "release_turn_slot", runId: RUN };
  const cases: readonly [RunState, RunEvent, boolean][] = [
    [at("provisioning"), { type: "sandbox_ready" }, true],
    [
      { tag: "in_turn", runId: RUN, turn: T1, attachActive: false },
      { type: "turn_committed", outcome: "continue" },
      true,
    ],
    [{ tag: "in_turn", runId: RUN, turn: T1, attachActive: false }, { type: "turn_limit" }, true],
    [{ tag: "in_turn", runId: RUN, turn: T1, attachActive: false }, stop, false],
    [{ tag: "in_turn", runId: RUN, turn: T1, attachActive: false }, { type: "turn_lost" }, false],
    [{ tag: "stopping", runId: RUN, interrupt: stopI }, { type: "interrupt_confirmed" }, true],
    [{ tag: "recovering", runId: RUN, turn: T1, attachActive: false }, stop, true],
    [{ tag: "admitting", runId: RUN, attachActive: false }, { type: "binding_exhausted" }, true],
    [{ tag: "admitting", runId: RUN, attachActive: false }, { type: "turn_reserved", turn: T1 }, false],
    [at("idle"), stop, false],
    [at("requested"), { type: "slots_granted" }, false],
  ];
  for (const [state, event, releases] of cases) {
    const next: Accepted<RunState> = accept(runTransition, state, event);
    assert.equal(
      next.effects.filter((e) => e.type === "release_turn_slot").length,
      releases ? 1 : 0,
      `${state.tag} × ${event.type}`,
    );
    if (releases) assert.ok(next.effects.some((e) => isDeepStrictEqual(e, release)));
  }
});

// Why: an interrupt during a turn is forwarded to the turn sub-machine, and the pending disposition decides how
// the run ends: a cancel ends cancelled and closes its waits, a stop or a fence ends stopped.
test("an interrupt in a turn is forwarded and the confirmation ends the run by its kind", () => {
  const inTurn: RunState = { tag: "in_turn", runId: RUN, turn: T1, attachActive: false };
  const stopping = accept(runTransition, inTurn, cancel);
  assert.deepEqual(stopping.effects, [{ type: "interrupt_turn", runId: RUN, interrupt: cancelI }]);
  const cancelled = accept(runTransition, stopping.state, { type: "interrupt_confirmed" });
  assert.deepEqual(cancelled.state, at("cancelled"));
  assert.ok(cancelled.effects.some((e) => e.type === "close_open_waits"));
  const refenced = accept(runTransition, stopping.state, fenced);
  assert.deepEqual(accept(runTransition, refenced.state, { type: "interrupt_confirmed" }).state, at("stopped"));
});

// Why: while an interrupt is pending, a stronger one replaces it and a weaker one never does (fence > cancel > stop),
// so a stop cannot undo a cancel's cleanup of open waits, and nothing can drop a fence's successor handling.
test("interrupt precedence in stopping is fence over cancel over stop, through confirmation", () => {
  const revoked: Interrupt = { kind: "fence", reason: "revoked" };
  const contained: Interrupt = { kind: "fence", reason: "contained" };
  const pairs: readonly [RunEvent, Interrupt][] = [
    [stop, stopI],
    [cancel, cancelI],
    [{ type: "run_fenced", reason: "revoked" }, revoked],
  ];
  const seconds: readonly [RunEvent, Interrupt][] = [
    [stop, stopI],
    [cancel, cancelI],
    [{ type: "run_fenced", reason: "contained" }, contained],
  ];
  const rank = { stop: 1, cancel: 2, fence: 3 } as const;
  const inTurn: RunState = { tag: "in_turn", runId: RUN, turn: T1, attachActive: false };
  for (const [first, firstI] of pairs) {
    for (const [second, secondI] of seconds) {
      const label = `${JSON.stringify(first)} then ${JSON.stringify(second)}`;
      const pending: RunState = accept(runTransition, accept(runTransition, inTurn, first).state, second).state;
      const winner = rank[secondI.kind] > rank[firstI.kind] ? secondI : firstI;
      assert.deepEqual(pending, { tag: "stopping", runId: RUN, interrupt: winner }, label);
      const confirmed: Accepted<RunState> = accept(runTransition, pending, { type: "interrupt_confirmed" });
      const cleansUp = confirmed.effects.some((e) => e.type === "close_open_waits");
      assert.deepEqual(confirmed.state, at(winner.kind === "cancel" ? "cancelled" : "stopped"), label);
      assert.equal(cleansUp, winner.kind === "cancel", label);
      if (winner.kind === "fence")
        assert.deepEqual(accept(runTransition, confirmed.state, { type: "successor_started" }).state, at("superseded"));
    }
  }
});

// Why: the committed turn's outcome and an active attach decide the run's next state; approval wins over
// waiting, waiting over attach, and only a plain outcome goes back to idle.
test("a committed or abandoned turn routes the run by outcome and attach", () => {
  const inTurn = (attachActive: boolean): RunState => ({ tag: "in_turn", runId: RUN, turn: T1, attachActive });
  const cases: readonly [RunState, RunEvent, RunState["tag"]][] = [
    [inTurn(true), { type: "turn_committed", outcome: "approval_requested" }, "awaiting_approval"],
    [inTurn(true), { type: "turn_committed", outcome: "waiting_for" }, "awaiting_input"],
    [inTurn(true), { type: "turn_committed", outcome: "continue" }, "attached"],
    [inTurn(false), { type: "turn_committed", outcome: "result" }, "idle"],
    [inTurn(false), { type: "turn_abandoned", waitingFor: true }, "awaiting_input"],
    [inTurn(true), { type: "turn_abandoned", waitingFor: false }, "attached"],
    [inTurn(false), { type: "turn_abandoned", waitingFor: false }, "idle"],
  ];
  for (const [state, event, tag] of cases) {
    const next: Accepted<RunState> = accept(runTransition, state, event);
    assert.equal(next.state.tag, tag, JSON.stringify(event));
  }
});

// Why: an attach requested during a turn is deferred to the turn's end, and an owner-typed input from the
// attach view is admitted as a turn that returns to attached.
test("an attach during a turn is deferred, and owner input from attached runs a turn that returns there", () => {
  const inTurn: RunState = { tag: "in_turn", runId: RUN, turn: T1, attachActive: false };
  const deferred = accept(runTransition, inTurn, { type: "attach_interactive" });
  assert.deepEqual(deferred.state, { ...inTurn, attachActive: true });
  const admit: RunEvent = { type: "admit_requested", inputAvailable: true, paused: false, ownerInput: true };
  const admitting = accept(runTransition, at("attached"), admit);
  const running = accept(runTransition, admitting.state, { type: "turn_reserved", turn: T1 });
  assert.deepEqual(running.state, { ...inTurn, attachActive: true });
});

// Why: the design's verdict for guard-only transitions: when the guard is false the sender is wrong, and the
// event must be rejected rather than ignored.
test("admission and recovery are rejected when their guard is false", () => {
  const paused: RunEvent = { type: "admit_requested", inputAvailable: true, paused: true, ownerInput: false };
  const notOwner: RunEvent = { type: "admit_requested", inputAvailable: true, paused: false, ownerInput: false };
  const recovering: RunState = { tag: "recovering", runId: RUN, turn: T1, attachActive: false };
  const ineligible: RunEvent = { type: "attempt_started", providerEligible: false, turn: T1 };
  for (const [state, event] of [
    [at("idle"), paused],
    [at("attached"), notOwner],
    [recovering, ineligible],
  ] as const) {
    assert.deepEqual(runTransition(state, event), {
      ok: false,
      error: { rejected: "invalid_transition", state, event },
    });
  }
  const resumed = accept(runTransition, recovering, { type: "attempt_started", providerEligible: true, turn: T1 });
  assert.deepEqual(resumed.state, { tag: "in_turn", runId: RUN, turn: T1, attachActive: false });
});

// Why: an interrupt during recovery must still reach the turn waiting in recovering_handoff, so its reservation is
// abandoned; an interrupt before any slot was granted withdraws the pending request instead of releasing a slot.
test("an interrupt in recovery reaches the turn, and one before the grant withdraws the slot request", () => {
  const recovering: RunState = { tag: "recovering", runId: RUN, turn: T1, attachActive: false };
  assert.deepEqual(accept(runTransition, recovering, cancel).effects, [
    { type: "interrupt_turn", runId: RUN, interrupt: cancelI },
    { type: "release_turn_slot", runId: RUN },
    { type: "close_open_waits", runId: RUN },
  ]);
  assert.deepEqual(accept(runTransition, at("requested"), stop).effects, [
    { type: "withdraw_slot_request", runId: RUN },
  ]);
});

// Why: a resume on a provider that is no longer eligible must not start a session there: the run stays
// stopped and a successor is requested by role.
test("a resume goes back to idle only when the provider is eligible, and otherwise requests a successor", () => {
  const eligible = accept(runTransition, at("stopped"), { type: "resume_explicit", providerEligible: true });
  assert.deepEqual(eligible.state, at("idle"));
  const removed = accept(runTransition, at("stopped"), { type: "resume_explicit", providerEligible: false });
  assert.deepEqual(removed.state, at("stopped"));
  assert.deepEqual(removed.effects, [{ type: "request_successor", runId: RUN }]);
});

// Why: replacement can fail after quota reset with a retained reservation and a grant.
test("failed replacement during admission releases the slot and retained turn", () => {
  const state = { ...at("admitting"), attachActive: false, turn: T1 };
  for (const type of ["failover_decided", "provision_failed", "auth_isolation_unsupported"] as const) {
    const next = accept(runTransition, state, { type });
    assert.deepEqual(next.state, type === "failover_decided" ? at("superseded") : { ...at("failed"), reason: type });
    assert.deepEqual(next.effects, [
      { type: "abandon_turn", turn: T1, reason: "failover_fresh_session" },
      { type: "release_turn_slot", runId: RUN },
    ]);
  }
});
