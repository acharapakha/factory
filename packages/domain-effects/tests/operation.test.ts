import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyStepEvent,
  type EffectIntent,
  nextStep,
  type OperationPlan,
  operationTransition,
  planOperation,
} from "@acharapakha/factory-domain-effects";
import { DIGEST, drive, OTHER_DIGEST, plan, shipped, T0 } from "./support.ts";

const release: EffectIntent = {
  operationKey: "item-1:release:1.2.0",
  effectClass: "release",
  inputDigest: DIGEST,
  onPartial: "complete_forward",
  // Listed out of order on purpose: the plan puts dependencies first.
  steps: [
    { stepKey: "publish", dependsOn: ["release"] },
    { stepKey: "release", dependsOn: ["tag"] },
    { stepKey: "tag", dependsOn: [] },
  ],
};

// Why: an operation key names one logical change: replanning with the same digest must return the stored plan
// with its receipts, and a different digest under the same key must be refused, or a retried proposal could
// apply a different change under an old key.
test("planOperation orders steps by dependency, is idempotent per key and refuses a changed digest", () => {
  const planned = planOperation(release, null);
  assert.ok(planned.ok);
  assert.deepEqual(
    planned.value.steps.map((s) => s.stepKey),
    ["tag", "release", "publish"],
  );
  const progressed = drive(planned.value, shipped("tag", T0)).plan;
  assert.deepEqual(planOperation(release, progressed), { ok: true, value: progressed });
  assert.deepEqual(planOperation({ ...release, inputDigest: OTHER_DIGEST }, progressed), {
    ok: false,
    error: { problem: "idempotency_conflict", stepKeys: [] },
  });
});

// Why: deps must form a DAG; a cycle would leave every step blocked forever, so the plan is refused with the
// steps involved.
test("planOperation refuses a dependency cycle", () => {
  const cyclic: EffectIntent = {
    ...release,
    steps: [
      { stepKey: "a", dependsOn: ["b"] },
      { stepKey: "b", dependsOn: ["a"] },
    ],
  };
  assert.deepEqual(planOperation(cyclic, null), {
    ok: false,
    error: { problem: "dependency_cycle", stepKeys: ["a", "b"] },
  });
});

// Why: a step is dispatched only when all its dependencies are verified; nextStep must point at the next
// eligible step and the operation must refuse an early dispatch, so a release is never published before its tag.
test("a step waits for its dependencies: nextStep and dispatch both hold the order", () => {
  const p = plan("op", [
    ["tag", []],
    ["release", ["tag"]],
  ]);
  assert.deepEqual(nextStep(p), { stepKey: "tag" });
  const early = applyStepEvent(drive(p, [["release", { type: "final_check_allowed" }]]).plan, "release", {
    type: "dispatch_started",
    at: T0,
  });
  assert.deepEqual(early.ok ? "accepted" : early.error, {
    rejected: "dependencies_not_verified",
    stepKey: "release",
    pending: ["tag"],
  });
  const tagged = drive(p, shipped("tag", T0)).plan;
  assert.deepEqual(nextStep(tagged), { stepKey: "release" });
  assert.equal(nextStep(drive(tagged, shipped("release", T0)).plan), "done");
});

const inProgress = (): OperationPlan =>
  drive(
    plan("op", [
      ["a", []],
      ["b", []],
    ]),
    [
      ["a", { type: "final_check_allowed" }],
      ["a", { type: "dispatch_started", at: T0 }],
    ],
  ).plan;

// Why: cancelling an item stops dispatching; when nothing was applied the operation is refused, otherwise it
// waits for the owner with the exact partial state, never silently half done.
test("item cancelled: refused when nothing applied, needs_owner with the partial state otherwise", () => {
  const dispatched = inProgress();
  // "a" was rejected before any mutation, so nothing was applied.
  const refused = operationTransition(drive(dispatched, [["a", { type: "call_failed_definitely" }]]).plan, {
    type: "item_cancelled",
  });
  assert.ok(refused.ok);
  assert.equal(refused.value.state.tag, "refused");

  const cancelled = operationTransition(dispatched, { type: "item_cancelled" });
  assert.ok(cancelled.ok);
  assert.equal(cancelled.value.state.tag, "needs_owner");
  assert.deepEqual(cancelled.value.effects, [
    { type: "stop_dispatching", operationKey: "op" },
    { type: "notify_owner", operationKey: "op", partial: { applied: [], notApplied: ["b"], unresolved: ["a"] } },
  ]);
  // Nothing more is dispatched while the owner decides.
  assert.equal(nextStep(cancelled.value.state), "blocked");
});

// Why: the owner's decision on a step resumes the operation (retry, adopt) or abandons it with the partial state
// kept; resuming while another step still waits for the owner would dispatch around an open question.
test("owner decisions on steps resume the operation only when no step still waits", () => {
  const both = drive(inProgress(), [
    ["b", { type: "final_check_allowed" }],
    ["b", { type: "dispatch_started", at: T0 }],
    ["a", { type: "call_succeeded" }],
    ["b", { type: "call_succeeded" }],
    ["a", { type: "probe_present_conflicting" }],
    ["b", { type: "probe_present_conflicting" }],
  ]).plan;
  assert.equal(both.tag, "needs_owner");

  const one = drive(both, [["a", { type: "owner_adopt", decisionRef: "d-1" }]]).plan;
  assert.equal(one.tag, "needs_owner");
  const resumed = drive(one, [["b", { type: "owner_retry", decisionRef: "d-2" }]]).plan;
  assert.equal(resumed.tag, "in_progress");
  assert.deepEqual(nextStep(resumed), { stepKey: "b" });

  const abandoned = drive(both, [["b", { type: "owner_abandon", decisionRef: "d-3" }]]).plan;
  assert.ok(abandoned.tag === "abandoned");
  assert.deepEqual(abandoned.partial, { applied: [], notApplied: [], unresolved: ["a", "b"] });
});

// Why: compensation runs as its own operation; the original records its key and ends compensated only when the
// compensation is verified, keeping the partial state it stopped with.
test("an operation waiting for the owner can be compensated", () => {
  const waiting = operationTransition(inProgress(), { type: "item_cancelled" });
  assert.ok(waiting.ok);
  const compensating = operationTransition(waiting.value.state, {
    type: "compensate_started",
    compensationKey: "op:compensate",
  });
  assert.ok(compensating.ok);
  const done = operationTransition(compensating.value.state, { type: "compensation_verified" });
  assert.ok(done.ok && done.value.state.tag === "compensated");
  assert.equal(done.value.state.compensationKey, "op:compensate");
  assert.deepEqual(done.value.state.partial, { applied: [], notApplied: ["b"], unresolved: ["a"] });
});
