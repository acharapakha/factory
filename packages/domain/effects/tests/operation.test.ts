import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyStepEvent,
  type EffectIntent,
  nextStep,
  type OperationPlan,
  operationTransition,
  planOperation,
} from "@acharapakha/factory-domain/effects";
import { DIGEST, drive, HOUR, instant, MINUTE, OTHER_DIGEST, plan, shipped, T0 } from "./support.ts";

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

// Why: an owner decision on one step ends only a wait for that step. A wait caused by a cancellation or a
// denial needs the owner's decision on the operation; resuming on a step decision would undo the cancel's
// stop and offer the next step for dispatch, or leave the denial unanswered.
test("a step's owner decision does not end a wait for a cancellation or a denial", () => {
  const cancelled = operationTransition(inProgress(), { type: "item_cancelled" });
  assert.ok(cancelled.ok);
  const afterAdopt = drive(cancelled.value.state, [
    ["a", { type: "call_succeeded" }],
    ["a", { type: "probe_present_conflicting" }],
    ["a", { type: "owner_adopt", decisionRef: "d-1" }],
  ]).plan;
  assert.ok(afterAdopt.tag === "needs_owner");
  assert.equal(afterAdopt.waitingFor, "cancelled");
  assert.equal(nextStep(afterAdopt), "blocked");

  const denied = drive(inProgress(), [
    ["a", { type: "call_succeeded" }],
    ["a", { type: "probe_present_conflicting" }],
    // A denial while the owner decides on "a" makes the wait one that "a" alone cannot end.
    ["b", { type: "final_check_denied" }],
    ["a", { type: "owner_adopt", decisionRef: "d-2" }],
  ]).plan;
  assert.ok(denied.tag === "needs_owner" && denied.waitingFor === "denied");
  const resolved = operationTransition(denied, { type: "owner_resolved", decision: "abandon", decisionRef: "d-3" });
  assert.ok(resolved.ok);
  assert.equal(resolved.value.state.tag, "abandoned");
});

// Why: when one step reroutes the operation while another is still in flight, the in-flight step must keep
// recording what it learns so the listed partial state stays exact, but nothing new may be dispatched.
test("after the operation ends, a step in flight still records its outcome but none is dispatched", () => {
  const rerouted = drive(inProgress(), [["b", { type: "final_check_condition_unmet" }]]).plan;
  assert.equal(rerouted.tag, "superseded_by_route");
  const settled = drive(rerouted, [
    ["a", { type: "call_failed_definitely" }],
    ["a", { type: "final_check_allowed" }],
  ]).plan;
  assert.ok(settled.tag === "superseded_by_route");
  assert.deepEqual(settled.partial, { applied: [], notApplied: ["a", "b"], unresolved: [] });
  const redispatch = applyStepEvent(settled, "a", { type: "dispatch_started", at: T0 });
  assert.equal(redispatch.ok ? "accepted" : redispatch.error.rejected, "invalid_transition");
});

// Why: a step whose every attempt was rejected before any mutation is provably not applied; listing it as
// unresolved would send the owner to check an external system for a change that never happened.
test("a step that spent its retry budget is listed as not applied", () => {
  const fail = [
    ["a", { type: "final_check_allowed" }],
    ["a", { type: "dispatch_started", at: T0 }],
    ["a", { type: "call_failed_definitely" }],
  ] as const;
  const run = drive(plan("op", [["a", []]]), [...fail, ...fail, ...fail]);
  assert.ok(run.plan.tag === "needs_owner");
  assert.deepEqual(run.plan.partial, { applied: [], notApplied: ["a"], unresolved: [] });
});

// Why: a cancel is final. It is accepted while the owner decides, and afterwards a retry or adopt can never
// reopen the operation for dispatch, in either order of cancel and owner decision; only abandon ends the wait.
test("a cancel is accepted while the owner decides and no owner decision reopens a cancelled operation", () => {
  const waiting = drive(inProgress(), [
    ["a", { type: "call_succeeded" }],
    ["a", { type: "probe_present_conflicting" }],
  ]).plan;
  assert.ok(waiting.tag === "needs_owner" && waiting.waitingFor === "step_owner");

  // Cancel, then decide.
  const cancelled = operationTransition(waiting, { type: "item_cancelled" });
  assert.ok(cancelled.ok && cancelled.value.state.tag === "needs_owner");
  assert.equal(cancelled.value.state.waitingFor, "cancelled");
  assert.deepEqual(cancelled.value.effects[0], { type: "stop_dispatching", operationKey: "op" });
  for (const decision of ["retry", "adopt"] as const) {
    const reopened = operationTransition(cancelled.value.state, { type: "owner_resolved", decision, decisionRef: "d" });
    assert.equal(reopened.ok ? reopened.value.state.tag : reopened.error.rejected, "invalid_transition");
  }
  const viaStep = drive(cancelled.value.state, [["a", { type: "owner_retry", decisionRef: "d-1" }]]).plan;
  assert.equal(viaStep.tag, "needs_owner");
  assert.equal(nextStep(viaStep), "blocked");
  const ended = operationTransition(cancelled.value.state, {
    type: "owner_resolved",
    decision: "abandon",
    decisionRef: "d-2",
  });
  assert.ok(ended.ok);
  assert.equal(ended.value.state.tag, "abandoned");

  // Decide, then cancel: "a" was observed, so it may have been applied and the cancel waits for the owner.
  const resumed = drive(waiting, [["a", { type: "owner_retry", decisionRef: "d-3" }]]).plan;
  assert.equal(resumed.tag, "in_progress");
  const cancelledLate = operationTransition(resumed, { type: "item_cancelled" });
  assert.ok(cancelledLate.ok && cancelledLate.value.state.tag === "needs_owner");
  assert.equal(cancelledLate.value.state.waitingFor, "cancelled");
  assert.equal(nextStep(cancelledLate.value.state), "blocked");
});

// Why: an attempt that was ambiguous may have changed the external system. That stays true through reconcile
// expiry, an owner retry and a cancel, so the cancel must end waiting for the owner with the step listed as
// unresolved, never `refused` ("nothing was applied"); only an authoritative absence clears it.
test("an ambiguous dispatch stays possibly applied through reconcile expiry, owner retry and cancel", () => {
  const retried = drive(plan("op", [["a", []]]), [
    ["a", { type: "final_check_allowed" }],
    ["a", { type: "dispatch_started", at: T0 }],
    ["a", { type: "call_ambiguous" }],
    ["a", { type: "reconcile_started" }],
    ["a", { type: "probe_absent_nonauth_or_unavailable", at: instant(T0 + 2 * HOUR) }],
    ["a", { type: "owner_retry", decisionRef: "d-1" }],
  ]).plan;
  assert.equal(retried.tag, "in_progress");
  const cancelled = operationTransition(retried, { type: "item_cancelled" });
  assert.ok(cancelled.ok && cancelled.value.state.tag === "needs_owner");
  assert.deepEqual(cancelled.value.state.partial, { applied: [], notApplied: [], unresolved: ["a"] });

  // An authoritative absence is the one thing that settles it.
  const settled = drive(plan("op", [["a", []]]), [
    ["a", { type: "final_check_allowed" }],
    ["a", { type: "dispatch_started", at: T0 }],
    ["a", { type: "call_ambiguous" }],
    ["a", { type: "reconcile_started" }],
    ["a", { type: "probe_absent_authoritative", at: instant(T0 + MINUTE) }],
  ]).plan;
  const refused = operationTransition(settled, { type: "item_cancelled" });
  assert.ok(refused.ok);
  assert.equal(refused.value.state.tag, "refused");
});
