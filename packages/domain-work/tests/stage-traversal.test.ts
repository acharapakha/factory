// The stage traversal machine through the package entry: runtime selection, planning, gating, and a
// runtime revocation that does or does not touch the traversal's set.

import assert from "node:assert/strict";
import { test } from "node:test";
import { type StageEvent, type StageState, stageTransition, type TraversalRef, type WorkEffect } from "../src/index.ts";
import { assignmentId, itemId } from "./ids.ts";

const traversal: TraversalRef = { itemId: itemId("item-1"), stageId: "build", traversalSeq: 1 };

function step(state: StageState, event: StageEvent) {
  const result = stageTransition(state, event);
  assert.ok(result.ok, `rejected ${event.type} in ${state.tag}`);
  return result.value;
}

/** Running on set `set-1`, whose artifacts are `agent-1` and `skills-1`. */
const running: StageState = {
  tag: "running",
  traversal,
  fanOut: false,
  runtimeDigest: "set-1",
  componentDigests: ["agent-1", "skills-1"],
};

// Why: the stage use case with fan-out; the runtime is selected, the plan creates the assignments, the
// gates are requested when the tasks are done, and the traversal exits with its findings. A new runtime
// set is recorded as a fact so the change is visible.
test("a fan-out stage selects its runtime, plans, runs, gates and exits", () => {
  const entered = step(
    { tag: "pending", traversal, fanOut: true, previousRuntimeDigest: "sha-old" },
    { type: "stage_entered" },
  );
  assert.deepEqual(entered.effects, [{ kind: "select_stage_runtime", traversal }]);
  const planning = step(entered.state, {
    type: "runtime_resolved",
    runtimeDigest: "sha-new",
    componentDigests: ["agent-2"],
  });
  assert.equal(planning.state.tag, "planning");
  assert.deepEqual(planning.effects, [
    { kind: "record_fact", fact: { fact: "version_set_advanced", traversal, runtimeDigest: "sha-new" } },
  ]);
  const running = step(planning.state, { type: "plan_accepted", taskIds: ["t1", "t2"] });
  assert.deepEqual(running.effects, [{ kind: "create_assignments", traversal, taskIds: ["t1", "t2"] }]);
  const gating = step(running.state, { type: "all_tasks_done" });
  assert.deepEqual(gating.effects, [{ kind: "request_gates", traversal }]);
  const exited = step(gating.state, { type: "all_gates_resolved", findings: ["finding-1"] });
  assert.deepEqual(exited.state, {
    tag: "exited",
    traversal,
    outcome: { variant: "passed" },
    findings: ["finding-1"],
  });
});

// Why: guard fan_out (false); a stage without planning runs at once, and an unchanged runtime set
// records no version change.
test("a stage without fan-out runs on its resolved runtime directly", () => {
  const resolving: StageState = {
    tag: "resolving_runtime",
    traversal,
    fanOut: false,
    previousRuntimeDigest: "set-1",
  };
  assert.deepEqual(
    step(resolving, { type: "runtime_resolved", runtimeDigest: "set-1", componentDigests: ["agent-1", "skills-1"] }),
    {
      state: running,
      effects: [],
    },
  );
});

// Why: guard affects_this_set (true); revoking one artifact of the traversal's set fences its runs
// before the selection runs again, so no run keeps writing on the revoked artifact.
test("a revocation of an artifact in the traversal's set fences its runs and selects again", () => {
  const next = step(running, { type: "runtime_revoked", digests: ["skills-1", "other-9"] });
  assert.deepEqual(next.state, { tag: "resolving_runtime", traversal, fanOut: false, previousRuntimeDigest: "set-1" });
  assert.deepEqual(next.effects, [
    { kind: "fence_traversal_runs", traversal },
    { kind: "select_stage_runtime", traversal },
  ]);
});

// Why: guard affects_this_set (false); a revocation of another set is an explicit, recorded no-op,
// never an invalid transition.
test("a revocation of another runtime set leaves the traversal running and is recorded", () => {
  const effects: readonly WorkEffect[] = [
    { kind: "record_fact", fact: { fact: "revocation_not_affecting", traversal, digests: ["other-9"] } },
  ];
  assert.deepEqual(step(running, { type: "runtime_revoked", digests: ["other-9"] }), {
    state: running,
    effects,
  });
});

// Why: with no runtime to run on, the traversal blocks and parks its item; when one is available it
// selects again.
test("an unavailable runtime blocks the traversal and parks the item until one is available", () => {
  const resolving: StageState = { tag: "resolving_runtime", traversal, fanOut: false, previousRuntimeDigest: null };
  const blocked = step(resolving, { type: "runtime_unavailable" });
  assert.equal(blocked.state.tag, "blocked_runtime");
  assert.deepEqual(blocked.effects, [{ kind: "item_event", itemId: traversal.itemId, event: "runtime_unavailable" }]);
  const again = step(blocked.state, { type: "runtime_available" });
  assert.deepEqual(again, { state: resolving, effects: [{ kind: "select_stage_runtime", traversal }] });
});

// Why: a refused plan fails the traversal with its reason recorded, instead of running an unbounded or
// cyclic plan, and the traversal exits with that reason once the gates resolve.
test("a rejected plan gates the traversal as failed and exits with the reason", () => {
  const planning: StageState = {
    tag: "planning",
    traversal,
    fanOut: true,
    runtimeDigest: "set-1",
    componentDigests: ["agent-1"],
  };
  const next = step(planning, { type: "plan_rejected", reason: "cyclic" });
  assert.deepEqual(next.state, {
    tag: "gating",
    traversal,
    fanOut: true,
    runtimeDigest: "set-1",
    componentDigests: ["agent-1"],
    outcome: { variant: "failed", reason: "cyclic" },
  });
  assert.deepEqual(next.effects, [
    { kind: "record_fact", fact: { fact: "plan_rejected", traversal, reason: "cyclic" } },
    { kind: "request_gates", traversal },
  ]);
  assert.deepEqual(step(next.state, { type: "all_gates_resolved", findings: [] }).state, {
    tag: "exited",
    traversal,
    outcome: { variant: "failed", reason: "cyclic" },
    findings: [],
  });
});

// Why: a task that failed after its retries fails the traversal, which still asks for its gates, since
// gating leaves only on their resolution (without the request it would wait forever), and exits failed.
test("a task failed after retries gates the traversal as failed and exits with the reason", () => {
  const gating = step(running, { type: "task_failed_after_retries", assignmentId: assignmentId("a-1") });
  assert.deepEqual(gating.effects, [{ kind: "request_gates", traversal }]);
  assert.deepEqual(step(gating.state, { type: "all_gates_resolved", findings: ["finding-2"] }).state, {
    tag: "exited",
    traversal,
    outcome: { variant: "failed", reason: "task_failed_after_retries" },
    findings: ["finding-2"],
  });
});

// Why: guard affects_this_set both ways while planning and while gating, not only while running; a
// revocation there of the traversal's artifact must select again, and one of another set must not.
test("a revocation while planning or gating selects again only when it touches the set", () => {
  const selected = { traversal, fanOut: true, runtimeDigest: "set-1", componentDigests: ["agent-1"] };
  const states: readonly StageState[] = [
    { tag: "planning", ...selected },
    { tag: "gating", ...selected, outcome: { variant: "passed" } },
  ];
  for (const state of states) {
    assert.deepEqual(
      step(state, { type: "runtime_revoked", digests: ["agent-1"] }),
      {
        state: { tag: "resolving_runtime", traversal, fanOut: true, previousRuntimeDigest: "set-1" },
        effects: [
          { kind: "fence_traversal_runs", traversal },
          { kind: "select_stage_runtime", traversal },
        ],
      },
      `affecting revocation in ${state.tag}`,
    );
    assert.deepEqual(
      step(state, { type: "runtime_revoked", digests: ["other-9"] }),
      {
        state,
        effects: [{ kind: "record_fact", fact: { fact: "revocation_not_affecting", traversal, digests: ["other-9"] } }],
      },
      `unaffecting revocation in ${state.tag}`,
    );
  }
});

// Why: an exited traversal is final; a late revocation must fail clearly instead of reopening it.
test("an exited traversal refuses a revocation", () => {
  const exited: StageState = { tag: "exited", traversal, outcome: { variant: "passed" }, findings: [] };
  const event: StageEvent = { type: "runtime_revoked", digests: ["agent-1"] };
  assert.deepEqual(stageTransition(exited, event), {
    ok: false,
    error: { rejected: "invalid_transition", state: exited, event },
  });
});
