// The task (assignment) machine through the package entry: Rule W on every wait, cancel reaching the
// task's children, and the typed outcomes of a linked item.

import assert from "node:assert/strict";
import { test } from "node:test";
import { type TaskEvent, type TaskState, taskTransition, type WorkEffect } from "../src/index.ts";
import { assignmentId, itemId, runId } from "./ids.ts";

const task = assignmentId("item-1:build:1:dev:t1");
const run = runId("run-1");
const running: TaskState = { tag: "running", assignmentId: task, runId: run };

function step(state: TaskState, event: TaskEvent) {
  const result = taskTransition(state, event);
  assert.ok(result.ok, `rejected ${event.type} in ${state.tag}`);
  return result.value;
}

const ruleW: readonly WorkEffect[] = [
  { kind: "release_turn_slot", assignmentId: task },
  { kind: "release_run_leases", assignmentId: task },
];

// Why: the owner-wait use case; a task that asks the owner gives back its slot and leases, comes back
// to ready on the answer, and finishes on the same run, so siblings are never starved by a long wait.
test("a task waits on an answer holding nothing, then runs to done", () => {
  let state = step({ tag: "pending", assignmentId: task }, { type: "deps_satisfied" }).state;
  state = step(state, { type: "run_started", runId: run }).state;
  const waiting = step(state, { type: "ask_sent", askRef: "ask-1" });
  assert.deepEqual(waiting.state, { tag: "waiting_answer", assignmentId: task, runId: run, askRef: "ask-1" });
  const back = step(waiting.state, { type: "answer" });
  assert.deepEqual(back, { state: { tag: "ready", assignmentId: task, runId: run }, effects: [] });
  state = step(back.state, { type: "run_started", runId: run }).state;
  const done = step(state, { type: "result_accepted", resultRef: "result-1" });
  assert.deepEqual(done.state, {
    tag: "done",
    assignmentId: task,
    outcome: { variant: "accepted", resultRef: "result-1" },
  });
});

// Why: Rule W; entering any wait state releases the turn slot and every run lease, so a two-day wait
// holds zero slots. One missing release would leak capacity for the whole wait.
test("every wait state is entered with both Rule W releases", () => {
  const entries: readonly [TaskEvent, TaskState["tag"]][] = [
    [{ type: "slot_unavailable" }, "waiting_capacity"],
    [{ type: "lease_queued", resourceRef: "db-1" }, "waiting_lease"],
    [{ type: "ask_sent", askRef: "ask-1" }, "waiting_answer"],
    [{ type: "approval_opened", approvalRef: "approval-1" }, "waiting_approval"],
    [{ type: "human_step_opened", stepId: "step-1", verificationHold: false }, "waiting_human_step"],
    [{ type: "spawn_edge_taken", linkedItemId: itemId("item-2") }, "waiting_linked_item"],
    [{ type: "binding_exhausted" }, "waiting_quota"],
    [{ type: "no_credential" }, "waiting_credential"],
  ];
  for (const [event, tag] of entries) {
    const next = step(running, event);
    assert.equal(next.state.tag, tag);
    assert.deepEqual(next.effects.slice(0, 2), ruleW, `${event.type} entered ${tag} without both releases`);
  }
});

// Why: the wait-for edge of a queued lease is recorded, so a cycle through leases and links can be found.
test("a queued lease records the wait-for edge", () => {
  const next = step(running, { type: "lease_queued", resourceRef: "db-1" });
  assert.deepEqual(next.effects.slice(2), [
    { kind: "record_fact", fact: { fact: "wait_for_edge", assignmentId: task, resourceRef: "db-1" } },
  ]);
});

// Why: the one exception to Rule W; a declared verification hold keeps the run's leases (the resource
// under verification stays as it is) but still gives back the turn slot.
test("a human step declared as a verification hold keeps the leases and releases the slot", () => {
  const next = step(running, { type: "human_step_opened", stepId: "step-1", verificationHold: true });
  assert.deepEqual(next.effects, [{ kind: "release_turn_slot", assignmentId: task }]);
});

// Why: cancel reaches every child; a cancelled task must cancel its run and an open human step, whose
// workflow would otherwise outlive the item.
test("a cancelled task waiting on a human step cancels its run and the step", () => {
  const waiting: TaskState = { tag: "waiting_human_step", assignmentId: task, runId: run, stepId: "step-1" };
  const next = step(waiting, { type: "task_cancelled" });
  assert.deepEqual(next.state, { tag: "cancelled", assignmentId: task });
  assert.deepEqual(next.effects, [
    { kind: "cancel_run", runId: run },
    { kind: "cancel_human_step", stepId: "step-1" },
  ]);
});

// Why: a task that never started a run has no child to cancel; cancelling it must not invent one.
test("a cancelled pending task cancels nothing else", () => {
  const next = step({ tag: "pending", assignmentId: task }, { type: "task_cancelled" });
  assert.deepEqual(next, { state: { tag: "cancelled", assignmentId: task }, effects: [] });
});

// Why: typed linked outcomes; a waiter superseded by other items closes as done with their links, and
// one whose linked item ended unresolved fails so the pack can escalate it, instead of waiting forever.
test("a linked item's outcome resumes, supersedes or fails the waiting task", () => {
  const waiting: TaskState = {
    tag: "waiting_linked_item",
    assignmentId: task,
    runId: run,
    linkedItemId: itemId("item-2"),
  };
  assert.deepEqual(step(waiting, { type: "linked_resumed" }).state, { tag: "ready", assignmentId: task, runId: run });
  assert.deepEqual(step(waiting, { type: "linked_superseded", by: [itemId("item-3")] }).state, {
    tag: "done",
    assignmentId: task,
    outcome: { variant: "superseded", by: [itemId("item-3")] },
  });
  assert.deepEqual(step(waiting, { type: "linked_ended_unresolved" }).state, {
    tag: "failed",
    assignmentId: task,
    reason: "linked_unresolved",
  });
});

// Why: a task that is done is final; a late cancel must fail clearly, not reopen it or cancel a run.
test("a done task refuses a cancel", () => {
  const done: TaskState = { tag: "done", assignmentId: task, outcome: { variant: "accepted", resultRef: "r" } };
  const event: TaskEvent = { type: "task_cancelled" };
  assert.deepEqual(taskTransition(done, event), {
    ok: false,
    error: { rejected: "invalid_transition", state: done, event },
  });
});
