import { describe, expect, it } from "bun:test";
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

describe("operation", () => {
  // Why: an operation key names one logical change: replanning with the same digest must return the stored plan
  // with its receipts, and a different digest under the same key must be refused, or a retried proposal could
  // apply a different change under an old key.
  it("planOperation orders steps by dependency, is idempotent per key and refuses a changed digest", () => {
    const planned = planOperation(release, null);
    if (!planned.ok) expect.unreachable();
    expect(planned.value.steps.map((s) => s.stepKey)).toStrictEqual(["tag", "release", "publish"]);
    const progressed = drive(planned.value, shipped("tag", T0)).plan;
    expect(planOperation(release, progressed)).toStrictEqual({ ok: true, value: progressed });
    expect(planOperation({ ...release, inputDigest: OTHER_DIGEST }, progressed)).toStrictEqual({
      ok: false,
      error: { problem: "idempotency_conflict", stepKeys: [] },
    });
  });

  // Why: deps must form a DAG; a cycle would leave every step blocked forever, so the plan is refused with the
  // steps involved.
  it("planOperation refuses a dependency cycle", () => {
    const cyclic: EffectIntent = {
      ...release,
      steps: [
        { stepKey: "a", dependsOn: ["b"] },
        { stepKey: "b", dependsOn: ["a"] },
      ],
    };
    expect(planOperation(cyclic, null)).toStrictEqual({
      ok: false,
      error: { problem: "dependency_cycle", stepKeys: ["a", "b"] },
    });
  });

  // Why: a step is dispatched only when all its dependencies are verified; nextStep must point at the next
  // eligible step and the operation must refuse an early dispatch, so a release is never published before its tag.
  it("a step waits for its dependencies: nextStep and dispatch both hold the order", () => {
    const p = plan("op", [
      ["tag", []],
      ["release", ["tag"]],
    ]);
    expect(nextStep(p)).toStrictEqual({ stepKey: "tag" });
    const early = applyStepEvent(drive(p, [["release", { type: "final_check_allowed" }]]).plan, "release", {
      type: "dispatch_started",
      at: T0,
    });
    expect(early.ok ? "accepted" : early.error).toStrictEqual({
      rejected: "dependencies_not_verified",
      stepKey: "release",
      pending: ["tag"],
    });
    const tagged = drive(p, shipped("tag", T0)).plan;
    expect(nextStep(tagged)).toStrictEqual({ stepKey: "release" });
    expect(nextStep(drive(tagged, shipped("release", T0)).plan)).toBe("done");
  });

  // Why: cancelling an item stops dispatching; when nothing was applied the operation is refused, otherwise it
  // waits for the owner with the exact partial state, never silently half done.
  it("item cancelled: refused when nothing applied, needs_owner with the partial state otherwise", () => {
    const dispatched = inProgress();
    // "a" was rejected before any mutation, so nothing was applied.
    const refused = operationTransition(drive(dispatched, [["a", { type: "call_failed_definitely" }]]).plan, {
      type: "item_cancelled",
    });
    if (!refused.ok) expect.unreachable();
    if (refused.value.state.tag !== "refused") expect.unreachable();

    const cancelled = operationTransition(dispatched, { type: "item_cancelled" });
    if (!cancelled.ok) expect.unreachable();
    if (cancelled.value.state.tag !== "needs_owner") expect.unreachable();
    expect(cancelled.value.effects).toStrictEqual([
      { type: "stop_dispatching", operationKey: "op" },
      { type: "notify_owner", operationKey: "op", partial: { applied: [], notApplied: ["b"], unresolved: ["a"] } },
    ]);
    // Nothing more is dispatched while the owner decides.
    expect(nextStep(cancelled.value.state)).toBe("blocked");
  });

  // Why: the owner's decision on a step resumes the operation (retry, adopt) or abandons it with the partial state
  // kept; resuming while another step still waits for the owner would dispatch around an open question.
  it("owner decisions on steps resume the operation only when no step still waits", () => {
    const both = drive(inProgress(), [
      ["b", { type: "final_check_allowed" }],
      ["b", { type: "dispatch_started", at: T0 }],
      ["a", { type: "call_succeeded" }],
      ["b", { type: "call_succeeded" }],
      ["a", { type: "probe_present_conflicting" }],
      ["b", { type: "probe_present_conflicting" }],
    ]).plan;
    if (both.tag !== "needs_owner") expect.unreachable();

    const one = drive(both, [["a", { type: "owner_adopt", decisionRef: "d-1" }]]).plan;
    if (one.tag !== "needs_owner") expect.unreachable();
    const resumed = drive(one, [["b", { type: "owner_retry", decisionRef: "d-2" }]]).plan;
    if (resumed.tag !== "in_progress") expect.unreachable();
    expect(nextStep(resumed)).toStrictEqual({ stepKey: "b" });

    const abandoned = drive(both, [["b", { type: "owner_abandon", decisionRef: "d-3" }]]).plan;
    if (!(abandoned.tag === "abandoned")) expect.unreachable();
    expect(abandoned.partial).toStrictEqual({ applied: [], notApplied: [], unresolved: ["a", "b"] });
  });

  // Why: compensation runs as its own operation; the original records its key and ends compensated only when the
  // compensation is verified, keeping the partial state it stopped with.
  it("an operation waiting for the owner can be compensated", () => {
    const waiting = operationTransition(inProgress(), { type: "item_cancelled" });
    if (!waiting.ok) expect.unreachable();
    const compensating = operationTransition(waiting.value.state, {
      type: "compensate_started",
      compensationKey: "op:compensate",
    });
    if (!compensating.ok) expect.unreachable();
    const done = operationTransition(compensating.value.state, { type: "compensation_verified" });
    if (!(done.ok && done.value.state.tag === "compensated")) expect.unreachable();
    if (done.value.state.compensationKey !== "op:compensate") expect.unreachable();
    expect(done.value.state.partial).toStrictEqual({ applied: [], notApplied: ["b"], unresolved: ["a"] });
  });

  // Why: an owner decision on one step ends only a wait for that step. A wait caused by a cancellation or a
  // denial needs the owner's decision on the operation; resuming on a step decision would undo the cancel's
  // stop and offer the next step for dispatch, or leave the denial unanswered.
  it("a step's owner decision does not end a wait for a cancellation or a denial", () => {
    const cancelled = operationTransition(inProgress(), { type: "item_cancelled" });
    if (!cancelled.ok) expect.unreachable();
    const afterAdopt = drive(cancelled.value.state, [
      ["a", { type: "call_succeeded" }],
      ["a", { type: "probe_present_conflicting" }],
      ["a", { type: "owner_adopt", decisionRef: "d-1" }],
    ]).plan;
    if (!(afterAdopt.tag === "needs_owner")) expect.unreachable();
    if (afterAdopt.waitingFor !== "cancelled") expect.unreachable();
    expect(nextStep(afterAdopt)).toBe("blocked");

    const denied = drive(inProgress(), [
      ["a", { type: "call_succeeded" }],
      ["a", { type: "probe_present_conflicting" }],
      // A denial while the owner decides on "a" makes the wait one that "a" alone cannot end.
      ["b", { type: "final_check_denied" }],
      ["a", { type: "owner_adopt", decisionRef: "d-2" }],
    ]).plan;
    if (!(denied.tag === "needs_owner" && denied.waitingFor === "denied")) expect.unreachable();
    const resolved = operationTransition(denied, { type: "owner_resolved", decision: "abandon", decisionRef: "d-3" });
    if (!resolved.ok) expect.unreachable();
    if (resolved.value.state.tag !== "abandoned") expect.unreachable();
  });

  // Why: when one step reroutes the operation while another is still in flight, the in-flight step must keep
  // recording what it learns so the listed partial state stays exact, but nothing new may be dispatched.
  it("after the operation ends, a step in flight still records its outcome but none is dispatched", () => {
    const rerouted = drive(inProgress(), [["b", { type: "final_check_condition_unmet" }]]).plan;
    if (rerouted.tag !== "superseded_by_route") expect.unreachable();
    const settled = drive(rerouted, [
      ["a", { type: "call_failed_definitely" }],
      ["a", { type: "final_check_allowed" }],
    ]).plan;
    if (!(settled.tag === "superseded_by_route")) expect.unreachable();
    expect(settled.partial).toStrictEqual({ applied: [], notApplied: ["a", "b"], unresolved: [] });
    const redispatch = applyStepEvent(settled, "a", { type: "dispatch_started", at: T0 });
    if ((redispatch.ok ? "accepted" : redispatch.error.rejected) !== "invalid_transition") expect.unreachable();
  });

  // Why: a step whose every attempt was rejected before any mutation is provably not applied; listing it as
  // unresolved would send the owner to check an external system for a change that never happened.
  it("a step that spent its retry budget is listed as not applied", () => {
    const fail = [
      ["a", { type: "final_check_allowed" }],
      ["a", { type: "dispatch_started", at: T0 }],
      ["a", { type: "call_failed_definitely" }],
    ] as const;
    const run = drive(plan("op", [["a", []]]), [...fail, ...fail, ...fail]);
    if (!(run.plan.tag === "needs_owner")) expect.unreachable();
    expect(run.plan.partial).toStrictEqual({ applied: [], notApplied: ["a"], unresolved: [] });
  });

  // Why: a cancel is final. It is accepted while the owner decides, and afterwards a retry or adopt can never
  // reopen the operation for dispatch, in either order of cancel and owner decision; only abandon ends the wait.
  it("a cancel is accepted while the owner decides and no owner decision reopens a cancelled operation", () => {
    const waiting = drive(inProgress(), [
      ["a", { type: "call_succeeded" }],
      ["a", { type: "probe_present_conflicting" }],
    ]).plan;
    if (!(waiting.tag === "needs_owner" && waiting.waitingFor === "step_owner")) expect.unreachable();

    // Cancel, then decide.
    const cancelled = operationTransition(waiting, { type: "item_cancelled" });
    if (!(cancelled.ok && cancelled.value.state.tag === "needs_owner")) expect.unreachable();
    if (cancelled.value.state.waitingFor !== "cancelled") expect.unreachable();
    expect(cancelled.value.effects[0]).toStrictEqual({ type: "stop_dispatching", operationKey: "op" });
    for (const decision of ["retry", "adopt"] as const) {
      const reopened = operationTransition(cancelled.value.state, {
        type: "owner_resolved",
        decision,
        decisionRef: "d",
      });
      if ((reopened.ok ? reopened.value.state.tag : reopened.error.rejected) !== "invalid_transition")
        expect.unreachable();
    }
    const viaStep = drive(cancelled.value.state, [["a", { type: "owner_retry", decisionRef: "d-1" }]]).plan;
    if (viaStep.tag !== "needs_owner") expect.unreachable();
    expect(nextStep(viaStep)).toBe("blocked");
    const ended = operationTransition(cancelled.value.state, {
      type: "owner_resolved",
      decision: "abandon",
      decisionRef: "d-2",
    });
    if (!ended.ok) expect.unreachable();
    if (ended.value.state.tag !== "abandoned") expect.unreachable();

    // Decide, then cancel: "a" was observed, so it may have been applied and the cancel waits for the owner.
    const resumed = drive(waiting, [["a", { type: "owner_retry", decisionRef: "d-3" }]]).plan;
    if (resumed.tag !== "in_progress") expect.unreachable();
    const cancelledLate = operationTransition(resumed, { type: "item_cancelled" });
    if (!(cancelledLate.ok && cancelledLate.value.state.tag === "needs_owner")) expect.unreachable();
    if (cancelledLate.value.state.waitingFor !== "cancelled") expect.unreachable();
    expect(nextStep(cancelledLate.value.state)).toBe("blocked");
  });

  // Why: an attempt that was ambiguous may have changed the external system. That stays true through reconcile
  // expiry, an owner retry and a cancel, so the cancel must end waiting for the owner with the step listed as
  // unresolved, never `refused` ("nothing was applied"); only an authoritative absence clears it.
  it("an ambiguous dispatch stays possibly applied through reconcile expiry, owner retry and cancel", () => {
    const retried = drive(plan("op", [["a", []]]), [
      ["a", { type: "final_check_allowed" }],
      ["a", { type: "dispatch_started", at: T0 }],
      ["a", { type: "call_ambiguous" }],
      ["a", { type: "reconcile_started" }],
      ["a", { type: "probe_absent_nonauth_or_unavailable", at: instant(T0 + 2 * HOUR) }],
      ["a", { type: "owner_retry", decisionRef: "d-1" }],
    ]).plan;
    if (retried.tag !== "in_progress") expect.unreachable();
    const cancelled = operationTransition(retried, { type: "item_cancelled" });
    if (!(cancelled.ok && cancelled.value.state.tag === "needs_owner")) expect.unreachable();
    expect(cancelled.value.state.partial).toStrictEqual({ applied: [], notApplied: [], unresolved: ["a"] });

    // An authoritative absence is the one thing that settles it.
    const settled = drive(plan("op", [["a", []]]), [
      ["a", { type: "final_check_allowed" }],
      ["a", { type: "dispatch_started", at: T0 }],
      ["a", { type: "call_ambiguous" }],
      ["a", { type: "reconcile_started" }],
      ["a", { type: "probe_absent_authoritative", at: instant(T0 + MINUTE) }],
    ]).plan;
    const refused = operationTransition(settled, { type: "item_cancelled" });
    if (!refused.ok) expect.unreachable();
    if (refused.value.state.tag !== "refused") expect.unreachable();
  });
});
