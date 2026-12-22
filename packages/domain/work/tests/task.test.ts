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
  assert.deepEqual(state, { tag: "ready", assignmentId: task, runId: null, linkedResume: null, leaseDenial: null });
  state = step(state, { type: "run_started", runId: run }).state;
  const waiting = step(state, { type: "ask_sent", askRef: "ask-1" });
  assert.deepEqual(waiting.state, { tag: "waiting_answer", assignmentId: task, runId: run, askRef: "ask-1" });
  const back = step(waiting.state, { type: "answer" });
  assert.deepEqual(back, {
    state: { tag: "ready", assignmentId: task, runId: run, linkedResume: null, leaseDenial: null },
    effects: [],
  });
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

// Why: the verification step takes custody of run leases while the task releases its turn slot.
test("a declared verification step takes custody of the run leases", () => {
  const next = step(running, { type: "human_step_opened", stepId: "step-1", verificationHold: true });
  assert.deepEqual(next.state, {
    tag: "waiting_human_step",
    assignmentId: task,
    runId: run,
    stepId: "step-1",
    verificationHold: true,
  });
  assert.deepEqual(next.effects, [
    { kind: "release_turn_slot", assignmentId: task },
    { kind: "hold_leases_for_verification", assignmentId: task, runId: run, stepId: "step-1" },
  ]);
});

// Why: finishing or cancelling a verification step must release its workflow-held leases.
test("leaving a verification step releases its leases on every exit", () => {
  const waiting = step(running, { type: "human_step_opened", stepId: "step-1", verificationHold: true }).state;
  for (const type of ["human_step_done", "human_step_cancelled", "task_cancelled"] as const) {
    const result = step(waiting, { type });
    assert.equal(result.state.tag, type === "task_cancelled" ? "cancelled" : "ready");
    assert.deepEqual(
      result.effects.filter((e) => e.kind === "release_verification_leases"),
      [
        {
          kind: "release_verification_leases",
          assignmentId: task,
          stepId: "step-1",
          reason: type === "task_cancelled" ? "task_cancelled" : "verification_done",
        },
      ],
    );
  }
});

// Why: the next run needs to know which resource was denied and why before requesting it again.
test("a lease denial wakes the queued task with the resource and reason", () => {
  const waiting = step(running, { type: "lease_queued", resourceRef: "db-1" }).state;
  for (const reasonCode of ["resource_retired", "wait_cycle"]) {
    assert.deepEqual(step(waiting, { type: "lease_denied", reasonCode }), {
      state: {
        tag: "ready",
        assignmentId: task,
        runId: run,
        linkedResume: null,
        leaseDenial: { resourceRef: "db-1", reasonCode },
      },
      effects: [],
    });
  }
});

// Why: cancel reaches every child; from every state that accepts it, a cancelled task cancels its run
// when it has one and an open human step, whose workflow would otherwise outlive the item, and invents
// no child when it has none.
test("a cancel from every cancellable state cancels exactly the task's children", () => {
  const withRun = { assignmentId: task, runId: run };
  const cancelRun: WorkEffect = { kind: "cancel_run", runId: run };
  const cases: readonly [TaskState, readonly WorkEffect[]][] = [
    [{ tag: "pending", assignmentId: task }, []],
    [{ tag: "ready", assignmentId: task, runId: null, linkedResume: null, leaseDenial: null }, []],
    [{ tag: "ready", ...withRun, linkedResume: null, leaseDenial: null }, [cancelRun]],
    [{ tag: "running", ...withRun }, [cancelRun]],
    [{ tag: "waiting_capacity", ...withRun }, [cancelRun]],
    [{ tag: "waiting_lease", ...withRun, resourceRef: "db-1" }, [cancelRun]],
    [{ tag: "waiting_answer", ...withRun, askRef: "ask-1" }, [cancelRun]],
    [{ tag: "waiting_approval", ...withRun, approvalRef: "approval-1" }, [cancelRun]],
    [
      { tag: "waiting_human_step", ...withRun, stepId: "step-1", verificationHold: false },
      [cancelRun, { kind: "cancel_human_step", stepId: "step-1" }],
    ],
    [{ tag: "waiting_linked_item", ...withRun, linkedItemId: itemId("item-2") }, [cancelRun]],
    [{ tag: "waiting_quota", ...withRun }, [cancelRun]],
    [{ tag: "waiting_credential", ...withRun }, [cancelRun]],
  ];
  for (const [state, effects] of cases) {
    assert.deepEqual(
      step(state, { type: "task_cancelled" }),
      { state: { tag: "cancelled", assignmentId: task }, effects },
      `cancel in ${state.tag}`,
    );
  }
});

// Why: Rule W's other half; every wake event leaves its wait for ready with the same run and nothing
// held, so the task re-acquires its slot through the queue rather than keeping one across the wait.
test("every wake event returns its wait to ready on the same run", () => {
  const withRun = { assignmentId: task, runId: run };
  const wakes: readonly [TaskState, TaskEvent][] = [
    [{ tag: "waiting_capacity", ...withRun }, { type: "slots_granted" }],
    [{ tag: "waiting_lease", ...withRun, resourceRef: "db-1" }, { type: "lease_granted" }],
    [{ tag: "waiting_answer", ...withRun, askRef: "ask-1" }, { type: "answer" }],
    [{ tag: "waiting_answer", ...withRun, askRef: "ask-1" }, { type: "no_answer" }],
    [{ tag: "waiting_approval", ...withRun, approvalRef: "approval-1" }, { type: "approved" }],
    [{ tag: "waiting_approval", ...withRun, approvalRef: "approval-1" }, { type: "denied" }],
    [{ tag: "waiting_approval", ...withRun, approvalRef: "approval-1" }, { type: "expired" }],
    [{ tag: "waiting_human_step", ...withRun, stepId: "step-1", verificationHold: false }, { type: "human_step_done" }],
    [
      { tag: "waiting_human_step", ...withRun, stepId: "step-1", verificationHold: false },
      { type: "human_step_cancelled" },
    ],
    [{ tag: "waiting_quota", ...withRun }, { type: "quota_reset" }],
    [{ tag: "waiting_quota", ...withRun }, { type: "failover_decided" }],
    [{ tag: "waiting_credential", ...withRun }, { type: "credential_provided" }],
    [{ tag: "waiting_credential", ...withRun }, { type: "human_step_done" }],
  ];
  for (const [state, event] of wakes) {
    assert.deepEqual(
      step(state, event),
      { state: { tag: "ready", ...withRun, linkedResume: null, leaseDenial: null }, effects: [] },
      `${event.type} in ${state.tag}`,
    );
  }
});

// Why: typed linked outcomes; a resumed waiter keeps the updated criteria and inputs for its next run,
// one superseded by other items closes as done with their links, and one whose linked item ended
// unresolved fails so the pack can escalate it, instead of waiting forever.
test("a linked item's outcome resumes, supersedes or fails the waiting task", () => {
  const waiting: TaskState = {
    tag: "waiting_linked_item",
    assignmentId: task,
    runId: run,
    linkedItemId: itemId("item-2"),
  };
  const resumed = step(waiting, { type: "linked_resumed", criteriaRef: "c-2", inputRefs: ["input-1", "input-2"] });
  assert.deepEqual(resumed.state, {
    tag: "ready",
    assignmentId: task,
    runId: run,
    linkedResume: { criteriaRef: "c-2", inputRefs: ["input-1", "input-2"] },
    leaseDenial: null,
  });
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
