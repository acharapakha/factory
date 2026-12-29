import { describe, expect, it } from "bun:test";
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
  if (!result.ok) expect.unreachable();
  return result.value;
}

function actionStep(state: CheckInActionState, event: CheckInActionEvent) {
  const result = work.checkInActionTransition(state, event);
  if (!result.ok) expect.unreachable();
  return result.value;
}

describe("check in", () => {
  // Why: only the designated turn or its original cutoff closes collection, and the cutoff never stops a run.
  it("collection keeps the original cutoff and rejects early, stale and late events", () => {
    if (work.checkInTriggerTransition(due, { ...offered, observedAt: collectUntil }).ok !== false) expect.unreachable();
    const collection = triggerStep(due, offered);
    expect(collection.effects).toStrictEqual([
      { kind: "check_in_gate", gate: offer },
      { kind: "arm_check_in_cutoff", scope, collectUntil },
    ]);
    if (work.checkInTriggerTransition(collection.state, { type: "cutoff", triggerId, observedAt: before }).ok !== false)
      expect.unreachable();
    if (work.checkInTriggerTransition(collection.state, offered).ok !== false) expect.unreachable();
    if (
      work.checkInTriggerTransition(collection.state, {
        type: "turn_closed",
        signal: { triggerId, logicalTurn: { ...turn, projectId: projectId("p2") } },
      }).ok !== false
    )
      expect.unreachable();
    const closed = triggerStep(collection.state, { type: "cutoff", triggerId, observedAt: collectUntil });
    if (closed.state.tag !== "ready") expect.unreachable();
    expect(closed.effects).toStrictEqual([
      { kind: "check_in_gate", gate: { variant: "withdraw", projectId: project, assignmentId: assignment, triggerId } },
      { kind: "request_check_in_assessment", scope },
    ]);
    if (
      work.checkInTriggerTransition(closed.state, { type: "turn_closed", signal: { triggerId, logicalTurn: turn } })
        .ok !== false
    )
      expect.unreachable();
  });

  // Why: stage exit without another turn and an ordinary closed offer both assess once, even with no report.
  it("the designated turn closure or no-turn boundary leads to one assessment", () => {
    const collecting = triggerStep(due, offered).state;
    const fromTurn = triggerStep(collecting, { type: "turn_closed", signal: { triggerId, logicalTurn: turn } });
    const fromExit = triggerStep(due, { type: "no_turn", triggerId });
    expect(fromTurn).toStrictEqual(fromExit);
    const immediate: CheckInTriggerState = { ...due, trigger: "no_answer" };
    if (work.checkInTriggerTransition(immediate, offered).ok !== false) expect.unreachable();
    const assessed = triggerStep(fromExit.state, { type: "decision_recorded", triggerId, outcome: "continue" });
    if (assessed.state.tag !== "assessed") expect.unreachable();
    if (work.checkInTriggerTransition(assessed.state, { type: "cancel", triggerId }).ok !== false) expect.unreachable();
  });

  // Why: cancellation withdraws the open offer or pending validator by phase and ignores late completions.
  it("trigger cancellation cleans up each live phase", () => {
    const collecting = triggerStep(due, offered).state;
    const ready = triggerStep(due, { type: "no_turn", triggerId }).state;
    const cancel: CheckInTriggerEvent = { type: "cancel", triggerId };
    expect(triggerStep(due, cancel).effects).toStrictEqual([]);
    expect(triggerStep(collecting, cancel).effects).toStrictEqual([
      { kind: "check_in_gate", gate: { variant: "withdraw", projectId: project, assignmentId: assignment, triggerId } },
    ]);
    const cancelled = triggerStep(ready, cancel);
    expect(cancelled.effects).toStrictEqual([{ kind: "cancel_check_in_assessment", scope }]);
    if (
      work.checkInTriggerTransition(cancelled.state, { type: "decision_recorded", triggerId, outcome: "continue" })
        .ok !== false
    )
      expect.unreachable();
  });

  // Why: stop must pause before releasing the assignment to allow a later resume.
  it("continue and stop release only this gate and stop emits at most one pause", () => {
    const released = actionStep(pending, { type: "continue", triggerId });
    expect<unknown>(released.effects).toStrictEqual([release]);
    expect<unknown>(actionStep(pending, { type: "stop", triggerId, itemStatus: "running" }).effects).toStrictEqual([
      { kind: "item_event", itemId: scope.itemId, event: "checkin_stop" },
      release,
    ]);
    const paused = actionStep(pending, { type: "stop", triggerId, itemStatus: "paused" });
    expect<unknown>(paused.effects).toStrictEqual([release]);
    if (work.checkInActionTransition(paused.state, { type: "stop", triggerId, itemStatus: "paused" }).ok !== false)
      expect.unreachable();
  });

  // Why: obsolete work must clear its gate even if it never offered advice.
  it("cancelling the pending action withdraws this gate once", () => {
    const cancel = { type: "cancel", triggerId } as const;
    const cancelled = actionStep(pending, cancel);
    expect<unknown>(cancelled.effects).toStrictEqual([withdraw]);
    if (work.checkInActionTransition(cancelled.state, cancel).ok !== false) expect.unreachable();
  });

  // Why: advice delivery is not application, including after a refusal or a reply for another assignment.
  it("nudge and switch await scoped durable acceptance and refusal may escalate", () => {
    for (const outcome of ["nudge", "switch_approach"] as const) {
      const signal = { projectId: project, assignmentId: assignment, triggerId, accepted: true };
      const accepted = { type: outcome, signal };
      if (work.checkInActionTransition(pending, accepted).ok !== false) expect.unreachable();
      const send = { type: "offer_advice", triggerId, outcome, itemStatus: "running" } as const;
      if (work.checkInActionTransition(pending, { ...send, itemStatus: "paused" }).ok !== false) expect.unreachable();
      const sent = actionStep(pending, send);
      expect(sent.effects).toStrictEqual([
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
      if (work.checkInActionTransition(sent.state, send).ok !== false) expect.unreachable();
      if (
        work.checkInActionTransition(sent.state, {
          ...accepted,
          signal: { ...signal, assignmentId: assignmentId("other") },
        }).ok !== false
      )
        expect.unreachable();
      if (
        work.checkInActionTransition(sent.state, { ...accepted, signal: { ...signal, accepted: false } }).ok !== false
      )
        expect.unreachable();
      if (actionStep(sent.state, accepted).state.tag !== "applied") expect.unreachable();
      const escalated = actionStep(sent.state, { type: "escalate", triggerId });
      if (escalated.state.tag !== "awaiting_owner") expect.unreachable();
      expect<unknown>(escalated.effects).toStrictEqual([
        withdraw,
        {
          kind: "check_in_question",
          question: { projectId: project, itemId: scope.itemId, triggerId, operation: "open" },
        },
      ]);
      const cancelled = actionStep(sent.state, { type: "cancel", triggerId });
      if (cancelled.state.tag !== "superseded") expect.unreachable();
      expect<unknown>(cancelled.effects).toStrictEqual([withdraw]);
      if (work.checkInActionTransition(cancelled.state, accepted).ok !== false) expect.unreachable();
    }
  });

  // Why: only a scoped verified owner answer may continue, and it releases only this gate.
  it("owner continue releases this gate and records the decision", () => {
    const escalated = actionStep(pending, { type: "escalate", triggerId });
    expect(escalated.effects).toStrictEqual([
      {
        kind: "check_in_question",
        question: { projectId: project, itemId: scope.itemId, triggerId, operation: "open" },
      },
    ]);
    if (
      work.checkInActionTransition(escalated.state, {
        type: "owner_continue",
        answer: { ...answer, projectId: projectId("p2") },
      }).ok !== false
    )
      expect.unreachable();
    const continued = actionStep(escalated.state, { type: "owner_continue", answer });
    expect(continued.state).toStrictEqual({
      tag: "applied",
      gate: scope,
      outcome: "owner_continue",
      decisionRef: answer.decisionRef,
    });
    expect<unknown>(continued.effects).toStrictEqual([release]);
  });

  // Why: the owner pause must also clear the gate for a later resume.
  it("owner pause releases this gate after pausing a running item", () => {
    const awaitingOwner = actionStep(pending, { type: "escalate", triggerId }).state;
    const paused = actionStep(awaitingOwner, { type: "owner_pause", answer, itemStatus: "running" });
    expect<unknown>(paused.effects).toStrictEqual([
      { kind: "item_event", itemId: scope.itemId, event: "human_pause" },
      release,
    ]);
    expect<unknown>(
      actionStep(awaitingOwner, { type: "owner_pause", answer, itemStatus: "paused" }).effects,
    ).toStrictEqual([release]);
    if (work.checkInActionTransition(paused.state, { type: "owner_pause", answer, itemStatus: "paused" }).ok !== false)
      expect.unreachable();
  });

  // Why: obsolete work clears the gate and the question, and late answers cannot restore either.
  it("cancelling owner review withdraws the question and gate", () => {
    const awaitingOwner = actionStep(pending, { type: "escalate", triggerId }).state;
    const cancelled = actionStep(awaitingOwner, { type: "cancel", triggerId });
    expect<unknown>(cancelled.effects).toStrictEqual([
      {
        kind: "check_in_question",
        question: { projectId: project, itemId: scope.itemId, triggerId, operation: "withdraw" },
      },
      withdraw,
    ]);
    if (work.checkInActionTransition(cancelled.state, { type: "owner_continue", answer }).ok !== false)
      expect.unreachable();
  });
});
