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
const release = {
  kind: "check_in_gate",
  gate: { variant: "release", projectId: project, assignmentId: assignment, triggerId },
};
const withdraw = {
  kind: "check_in_gate",
  gate: { variant: "withdraw", projectId: project, assignmentId: assignment, triggerId },
};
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

// Why: stop must pause before releasing the assignment to allow a later resume.
test("continue and stop release only this gate and stop emits at most one pause", () => {
  const released = actionStep(pending, { type: "continue", triggerId });
  assert.deepEqual(released.effects, [release]);
  assert.deepEqual(actionStep(pending, { type: "stop", triggerId, itemStatus: "running" }).effects, [
    { kind: "item_event", itemId: scope.itemId, event: "checkin_stop" },
    release,
  ]);
  const paused = actionStep(pending, { type: "stop", triggerId, itemStatus: "paused" });
  assert.deepEqual(paused.effects, [release]);
  assert.equal(work.checkInActionTransition(paused.state, { type: "stop", triggerId, itemStatus: "paused" }).ok, false);
});

// Why: obsolete work must clear its gate even if it never offered advice.
test("cancelling the pending action withdraws this gate once", () => {
  const cancel = { type: "cancel", triggerId } as const;
  const cancelled = actionStep(pending, cancel);
  assert.deepEqual(cancelled.effects, [withdraw]);
  assert.equal(work.checkInActionTransition(cancelled.state, cancel).ok, false);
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
    const escalated = actionStep(sent.state, { type: "escalate", triggerId });
    assert.equal(escalated.state.tag, "awaiting_owner");
    assert.deepEqual(escalated.effects, [
      withdraw,
      {
        kind: "check_in_question",
        question: { projectId: project, itemId: scope.itemId, triggerId, operation: "open" },
      },
    ]);
    const cancelled = actionStep(sent.state, { type: "cancel", triggerId });
    assert.equal(cancelled.state.tag, "superseded");
    assert.deepEqual(cancelled.effects, [withdraw]);
    assert.equal(work.checkInActionTransition(cancelled.state, accepted).ok, false);
  }
});

// Why: only a scoped verified owner answer may continue, and it releases only this gate.
test("owner continue releases this gate and records the decision", () => {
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
  assert.deepEqual(continued.effects, [release]);
});

// Why: the owner pause must also clear the gate for a later resume.
test("owner pause releases this gate after pausing a running item", () => {
  const awaitingOwner = actionStep(pending, { type: "escalate", triggerId }).state;
  const paused = actionStep(awaitingOwner, { type: "owner_pause", answer, itemStatus: "running" });
  assert.deepEqual(paused.effects, [{ kind: "item_event", itemId: scope.itemId, event: "human_pause" }, release]);
  assert.deepEqual(actionStep(awaitingOwner, { type: "owner_pause", answer, itemStatus: "paused" }).effects, [release]);
  assert.equal(
    work.checkInActionTransition(paused.state, { type: "owner_pause", answer, itemStatus: "paused" }).ok,
    false,
  );
});

// Why: obsolete work clears the gate and the question, and late answers cannot restore either.
test("cancelling owner review withdraws the question and gate", () => {
  const awaitingOwner = actionStep(pending, { type: "escalate", triggerId }).state;
  const cancelled = actionStep(awaitingOwner, { type: "cancel", triggerId });
  assert.deepEqual(cancelled.effects, [
    {
      kind: "check_in_question",
      question: { projectId: project, itemId: scope.itemId, triggerId, operation: "withdraw" },
    },
    withdraw,
  ]);
  assert.equal(work.checkInActionTransition(cancelled.state, { type: "owner_continue", answer }).ok, false);
});
