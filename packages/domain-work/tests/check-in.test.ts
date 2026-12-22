import assert from "node:assert/strict";
import { test } from "node:test";
import type { CheckInAnsweredSignal, CheckInGateSignal } from "@acharapakha/factory-contracts";
import type { CheckInActionEvent, CheckInActionState, CheckInTriggerEvent, CheckInTriggerState } from "../src/index.ts";
import * as work from "../src/index.ts";
import { assignmentId, itemId, projectId, turnSeq } from "./ids.ts";

const scope = {
  projectId: projectId("p1"),
  itemId: itemId("item-1"),
  assignmentId: assignmentId("assignment-1"),
  triggerId: "check-1",
};
const { projectId: project, assignmentId: assignment, triggerId } = scope;
const turn = { projectId: project, assignmentId: assignment, logicalTurnSeq: turnSeq(3) };
const before = "2026-01-01T00:04:59.999Z";
const collectUntil = "2026-01-01T00:05:00.000Z";
const offer: Extract<CheckInGateSignal, { variant: "offer" }> = {
  variant: "offer",
  projectId: project,
  assignmentId: assignment,
  triggerId,
  offerRef: "offer-1",
  collectUntil,
};
const due: CheckInTriggerState = { tag: "due", gate: scope, trigger: "every_turns" };
const pending: CheckInActionState = { tag: "pending", gate: scope };
const offered: CheckInTriggerEvent = { type: "offered", offer, logicalTurn: turn, observedAt: before };
const answer: CheckInAnsweredSignal = {
  projectId: project,
  itemId: scope.itemId,
  triggerId,
  decisionRef: "decision-1",
};

function triggerStep(state: CheckInTriggerState, event: CheckInTriggerEvent) {
  const result = work.checkInTriggerTransition(state, event);
  assert.ok(result.ok);
  return result.value;
}

function actionStep(state: CheckInActionState, event: CheckInActionEvent) {
  const result = work.checkInActionTransition(state, event);
  assert.ok(result.ok);
  return result.value;
}

// Why: only the designated turn or its original cutoff closes collection, and the cutoff never stops a run.
test("collection keeps the original cutoff and rejects early, stale and late events", () => {
  assert.equal(work.checkInTriggerTransition(due, { ...offered, observedAt: collectUntil }).ok, false);
  const collection = triggerStep(due, offered);
  assert.deepEqual(collection.effects, [
    { kind: "check_in_gate", gate: offer },
    { kind: "arm_check_in_cutoff", scope, collectUntil },
  ]);
  assert.equal(
    work.checkInTriggerTransition(collection.state, { type: "cutoff", triggerId, observedAt: before }).ok,
    false,
  );
  assert.equal(work.checkInTriggerTransition(collection.state, offered).ok, false);
  assert.equal(
    work.checkInTriggerTransition(collection.state, {
      type: "turn_closed",
      signal: { triggerId, logicalTurn: { ...turn, projectId: projectId("p2") } },
    }).ok,
    false,
  );
  const closed = triggerStep(collection.state, { type: "cutoff", triggerId, observedAt: collectUntil });
  assert.equal(closed.state.tag, "ready");
  assert.deepEqual(closed.effects, [
    { kind: "check_in_gate", gate: { variant: "withdraw", projectId: project, assignmentId: assignment, triggerId } },
    { kind: "request_check_in_assessment", scope },
  ]);
  assert.equal(
    work.checkInTriggerTransition(closed.state, { type: "turn_closed", signal: { triggerId, logicalTurn: turn } }).ok,
    false,
  );
});

// Why: stage exit without another turn and an ordinary closed offer both assess once, even with no report.
test("the designated turn closure or no-turn boundary leads to one assessment", () => {
  const collecting = triggerStep(due, offered).state;
  const fromTurn = triggerStep(collecting, { type: "turn_closed", signal: { triggerId, logicalTurn: turn } });
  const fromExit = triggerStep(due, { type: "no_turn", triggerId });
  assert.deepEqual(fromTurn, fromExit);
  const immediate: CheckInTriggerState = { ...due, trigger: "no_answer" };
  assert.equal(work.checkInTriggerTransition(immediate, offered).ok, false);
  const assessed = triggerStep(fromExit.state, { type: "decision_recorded", triggerId, outcome: "continue" });
  assert.equal(assessed.state.tag, "assessed");
  assert.equal(work.checkInTriggerTransition(assessed.state, { type: "cancel", triggerId }).ok, false);
});

// Why: cancellation withdraws the open offer or pending validator by phase and ignores late completions.
test("trigger cancellation cleans up each live phase", () => {
  const collecting = triggerStep(due, offered).state;
  const ready = triggerStep(due, { type: "no_turn", triggerId }).state;
  const cancel: CheckInTriggerEvent = { type: "cancel", triggerId };
  assert.deepEqual(triggerStep(due, cancel).effects, []);
  assert.deepEqual(triggerStep(collecting, cancel).effects, [
    { kind: "check_in_gate", gate: { variant: "withdraw", projectId: project, assignmentId: assignment, triggerId } },
  ]);
  const cancelled = triggerStep(ready, cancel);
  assert.deepEqual(cancelled.effects, [{ kind: "cancel_check_in_assessment", scope }]);
  assert.equal(
    work.checkInTriggerTransition(cancelled.state, { type: "decision_recorded", triggerId, outcome: "continue" }).ok,
    false,
  );
});

// Why: the action releases only its own gate and stop emits the existing pause event only when running.
test("continue releases this gate and stop is idempotent on a paused item", () => {
  const released = actionStep(pending, { type: "continue", triggerId });
  assert.deepEqual(released.effects, [
    { kind: "check_in_gate", gate: { variant: "release", projectId: project, assignmentId: assignment, triggerId } },
  ]);
  assert.deepEqual(actionStep(pending, { type: "stop", triggerId, itemStatus: "running" }).effects, [
    { kind: "item_event", itemId: scope.itemId, event: "checkin_stop" },
  ]);
  const paused = actionStep(pending, { type: "stop", triggerId, itemStatus: "paused" });
  assert.deepEqual(paused.effects, []);
  assert.equal(work.checkInActionTransition(paused.state, { type: "stop", triggerId, itemStatus: "paused" }).ok, false);
});

// Why: advice delivery is not application, including after a refusal or a reply for another assignment.
test("nudge and switch await scoped durable acceptance and refusal may escalate", () => {
  for (const outcome of ["nudge", "switch_approach"] as const) {
    const signal = { projectId: project, assignmentId: assignment, triggerId, accepted: true };
    const accepted = { type: outcome, signal };
    assert.equal(work.checkInActionTransition(pending, accepted).ok, false);
    const send = { type: "offer_advice", triggerId, outcome, itemStatus: "running" } as const;
    assert.equal(work.checkInActionTransition(pending, { ...send, itemStatus: "paused" }).ok, false);
    const sent = actionStep(pending, send);
    assert.deepEqual(sent.effects, [
      {
        kind: "check_in_gate",
        gate: {
          variant: "release",
          projectId: project,
          assignmentId: assignment,
          triggerId,
          advice: { switchApproach: outcome === "switch_approach" },
        },
      },
    ]);
    assert.equal(work.checkInActionTransition(sent.state, send).ok, false);
    assert.equal(
      work.checkInActionTransition(sent.state, {
        ...accepted,
        signal: { ...signal, assignmentId: assignmentId("other") },
      }).ok,
      false,
    );
    assert.equal(
      work.checkInActionTransition(sent.state, { ...accepted, signal: { ...signal, accepted: false } }).ok,
      false,
    );
    assert.equal(actionStep(sent.state, accepted).state.tag, "applied");
    assert.equal(actionStep(sent.state, { type: "escalate", triggerId }).state.tag, "awaiting_owner");
    const cancelled = actionStep(sent.state, { type: "cancel", triggerId });
    assert.equal(cancelled.state.tag, "superseded");
    assert.deepEqual(cancelled.effects, [
      { kind: "check_in_gate", gate: { variant: "withdraw", projectId: project, assignmentId: assignment, triggerId } },
    ]);
    assert.equal(work.checkInActionTransition(cancelled.state, accepted).ok, false);
  }
});

// Why: only a scoped verified owner exit can resolve an escalation, and cancellation wins over a late answer.
test("owner may continue, pause, or lose the question to cancellation", () => {
  const escalated = actionStep(pending, { type: "escalate", triggerId });
  assert.deepEqual(escalated.effects, [
    {
      kind: "check_in_question",
      question: { projectId: project, itemId: scope.itemId, triggerId, operation: "open" },
    },
  ]);
  assert.equal(
    work.checkInActionTransition(escalated.state, {
      type: "owner_continue",
      answer: { ...answer, projectId: projectId("p2") },
    }).ok,
    false,
  );
  const continued = actionStep(escalated.state, { type: "owner_continue", answer });
  assert.deepEqual(continued.state, {
    tag: "applied",
    gate: scope,
    outcome: "owner_continue",
    decisionRef: answer.decisionRef,
  });
  assert.equal(continued.effects[0]?.kind, "check_in_gate");
  assert.deepEqual(actionStep(escalated.state, { type: "owner_pause", answer, itemStatus: "running" }).effects, [
    { kind: "item_event", itemId: scope.itemId, event: "human_pause" },
  ]);
  assert.deepEqual(actionStep(escalated.state, { type: "owner_pause", answer, itemStatus: "paused" }).effects, []);
  const cancelled = actionStep(escalated.state, { type: "cancel", triggerId });
  assert.deepEqual(cancelled.effects, [
    {
      kind: "check_in_question",
      question: { projectId: project, itemId: scope.itemId, triggerId, operation: "withdraw" },
    },
  ]);
  assert.equal(work.checkInActionTransition(cancelled.state, { type: "owner_continue", answer }).ok, false);
});
