// Black-box tests of the human-only step through the package entry: events in, states, effects
// and rejections out. The sequences are the lifecycle scenarios `human-step-reported-failure`
// and `human-step-late-report` replayed against the typed machine.

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type HumanStep,
  type HumanStepEvent,
  type HumanStepState,
  openStep,
  reminderDue,
  stepTransition,
} from "@acharapakha/factory-domain-handover";
import type { Instant } from "@acharapakha/factory-kernel";

/** An instant in whole milliseconds; the JSON route brands it as persistence does. */
const at = (ms: number): Instant => JSON.parse(String(ms));
const HOUR = 3_600_000;
const STEP: HumanStep = { stepId: "hs-1", reminderEveryMs: 24 * HOUR };

/** Runs events in order and returns the last state, failing on the first rejection. */
function run(state: HumanStepState, events: readonly HumanStepEvent[]): HumanStepState {
  let current = state;
  for (const event of events) {
    const next = stepTransition(current, event);
    assert.ok(next.ok, `${current.tag} refused ${event.type}`);
    current = next.value.state;
  }
  return current;
}

// Why: a report of failure must not end the step; only the factory's own check of the external
// result decides, and only an observation it accepts makes the step done.
test("a reported failure goes through verification and ends done on the observed evidence", () => {
  const withHuman = run(openStep(STEP), [{ type: "handed_over", at: at(0) }]);
  assert.equal(withHuman.tag, "with_human");
  const report = { outcome: "failed", note: "pasted output" } as const;
  const done = run(withHuman, [
    { type: "report_received", report },
    { type: "verify_started" },
    { type: "recheck_due" },
    { type: "verify_ok", evidenceRef: "ev-registry" },
  ]);
  assert.deepEqual(done, { tag: "done", step: STEP, evidenceRef: "ev-registry", report });
});

// Why: a check that finds the result incomplete hands the step back to the person, with the
// reminder interval counted afresh from that moment.
test("a failed verification returns the step to the human and restarts the reminder clock", () => {
  const back = run(openStep(STEP), [
    { type: "handed_over", at: at(0) },
    { type: "external_observed" },
    { type: "verify_not_ok", at: at(30 * HOUR) },
  ]);
  assert.deepEqual(back, { tag: "with_human", step: STEP, remindFrom: at(30 * HOUR) });
  assert.equal(reminderDue(back, at(53 * HOUR)), false);
  assert.equal(reminderDue(back, at(54 * HOUR)), true);
});

// Why: reminders are the only timer while the step is with the human; one fires when the
// interval has passed since the hand-over or the last reminder, and never outside `with_human`.
test("reminderDue counts from the last contact and is false outside with_human", () => {
  const handed = run(openStep(STEP), [{ type: "handed_over", at: at(0) }]);
  assert.equal(reminderDue(handed, at(24 * HOUR - 1)), false);
  assert.equal(reminderDue(handed, at(24 * HOUR)), true);

  const reminded = stepTransition(handed, { type: "reminder_due", at: at(24 * HOUR) });
  assert.ok(reminded.ok);
  assert.deepEqual(reminded.value.effects, [{ kind: "send_reminder", stepId: "hs-1" }]);
  assert.equal(reminded.value.state.tag, "with_human");
  assert.equal(reminderDue(reminded.value.state, at(47 * HOUR)), false);

  const verifying = run(handed, [{ type: "external_observed" }]);
  assert.equal(reminderDue(verifying, at(1000 * HOUR)), false);
});

// Why: the hand-over is what sends the person their instructions, and every way into
// verification (an observation, a report being checked, a recheck) starts the factory's check;
// the workflow acts on these effects alone.
test("hand-over sends the instructions and each entry to verifying asks for a check", () => {
  const effects = (state: HumanStepState, event: HumanStepEvent) => {
    const next = stepTransition(state, event);
    assert.ok(next.ok, `${state.tag} refused ${event.type}`);
    return { state: next.value.state, effects: next.value.effects };
  };
  const verify = [{ kind: "verify", stepId: "hs-1" }];
  const handed = effects(openStep(STEP), { type: "handed_over", at: at(0) });
  assert.deepEqual(handed.effects, [{ kind: "send_instructions", stepId: "hs-1" }]);
  assert.deepEqual(effects(handed.state, { type: "external_observed" }).effects, verify);
  const reported = effects(handed.state, { type: "report_received", report: { outcome: "done" } });
  assert.deepEqual(reported.effects, []);
  const started = effects(reported.state, { type: "verify_started" });
  assert.deepEqual(started.effects, verify);
  assert.deepEqual(effects(started.state, { type: "recheck_due" }).effects, verify);
});

// Why: the late-report scenario end to end: reminders stop outside `with_human` and resume after a
// failed check, and a report after `done` is not applied but named `late_report`, so the caller
// records it as evidence; any other refused event is `invalid_transition`, naming state and event.
test("late-report scenario: reminders pause during verification, a late report is late_report", () => {
  let state = run(openStep(STEP), [
    { type: "handed_over", at: at(0) },
    { type: "reminder_due", at: at(24 * HOUR) },
    { type: "external_observed" },
  ]);
  const paused = stepTransition(state, { type: "reminder_due", at: at(48 * HOUR) });
  assert.deepEqual(paused, {
    ok: false,
    error: { rejected: "invalid_transition", state, event: { type: "reminder_due", at: at(48 * HOUR) } },
  });
  state = run(state, [
    { type: "verify_not_ok", at: at(49 * HOUR) },
    { type: "reminder_due", at: at(73 * HOUR) },
    { type: "external_observed" },
    { type: "verify_ok", evidenceRef: "ev-app" },
  ]);
  assert.equal(state.tag, "done");
  const report = { type: "report_received", report: { outcome: "done" } } as const;
  assert.deepEqual(stepTransition(state, report), {
    ok: false,
    error: { rejected: "late_report", state, event: report },
  });
});

// Why: the parent's cancel closes the step from every open state, and a report that arrives
// after the cancel is a late report, not a reopening.
test("cancel closes the step from every open state; a later report is late_report", () => {
  const handed = run(openStep(STEP), [{ type: "handed_over", at: at(0) }]);
  const open: readonly HumanStepState[] = [
    openStep(STEP),
    handed,
    run(handed, [{ type: "report_received", report: { outcome: "done" } }]),
    run(handed, [{ type: "external_observed" }]),
  ];
  assert.deepEqual(
    open.map((state) => state.tag),
    ["preparing", "with_human", "reported", "verifying"],
  );
  for (const state of open) {
    const cancelled = stepTransition(state, { type: "cancel" });
    assert.deepEqual(cancelled, { ok: true, value: { state: { tag: "cancelled", step: STEP }, effects: [] } });
  }
  const cancelled = run(handed, [{ type: "cancel" }]);
  const report = { type: "report_received", report: { outcome: "failed" } } as const;
  assert.deepEqual(stepTransition(cancelled, report), {
    ok: false,
    error: { rejected: "late_report", state: cancelled, event: report },
  });
});
