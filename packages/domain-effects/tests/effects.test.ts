import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  classifyProbe,
  nextStep,
  type OperationEvent,
  type OperationState,
  operationTransition,
  planOperation,
  type StepEvent,
  type StepState,
  stepTransition,
} from "../src/index.ts";

describe("domain-effects: stepTransition", () => {
  // Why: guards the happy-path receipt lifecycle (proposed -> authorized -> dispatching -> observed -> verified)
  // so a step is never treated as verified without final check, dispatch and verification.
  it("advances a step through proposed, authorized, dispatching, observed and verified", () => {
    let state: StepState = {
      tag: "proposed",
      stepKey: "release:push-tag",
      retries: 0,
      maxRetries: 2,
      reconciles: 0,
      maxReconciles: 2,
    };

    const r1 = stepTransition(state, { type: "final_check_allowed" });
    assert.equal(r1.ok, true);
    state = r1.value.state;
    assert.equal(state.tag, "authorized");

    const r2 = stepTransition(state, { type: "dispatch_started" });
    assert.equal(r2.ok, true);
    state = r2.value.state;
    assert.equal(state.tag, "dispatching");

    const r3 = stepTransition(state, { type: "call_succeeded", externalRef: "refs/tags/v1.0.0" });
    assert.equal(r3.ok, true);
    state = r3.value.state;
    assert.equal(state.tag, "observed");

    const r4 = stepTransition(state, { type: "probe_present_matching", externalRef: "refs/tags/v1.0.0" });
    assert.equal(r4.ok, true);
    assert.equal(r4.value.state.tag, "verified");
  });

  // Why: guards ambiguous crash recovery (dispatching -> uncertain -> reconciling) so authoritative absence
  // returns the step to proposed for re-dispatch while a conflicting target escalates to needs_owner.
  it("recovers an uncertain step on authoritative absence and escalates on conflict", () => {
    const dispatching: StepState = {
      tag: "dispatching",
      stepKey: "release:push-tag",
      retries: 0,
      maxRetries: 2,
      reconciles: 0,
      maxReconciles: 2,
    };

    const uncertain = stepTransition(dispatching, { type: "call_ambiguous", reason: "worker_crash" });
    assert.equal(uncertain.ok, true);
    assert.equal(uncertain.value.state.tag, "uncertain");
    assert.deepEqual(uncertain.value.effects, [{ kind: "probe_step", stepKey: "release:push-tag" }]);

    const reconciling = stepTransition(uncertain.value.state, { type: "reconcile_started" });
    assert.equal(reconciling.ok, true);
    assert.equal(reconciling.value.state.tag, "reconciling");

    // Authoritative absence returns to proposed (eligible for re-dispatch).
    const absent = stepTransition(reconciling.value.state, { type: "probe_absent_authoritative" });
    assert.equal(absent.ok, true);
    assert.equal(absent.value.state.tag, "proposed");

    // Conflicting external state escalates to needs_owner, never overwriting.
    const conflict = stepTransition(reconciling.value.state, {
      type: "probe_present_conflicting",
      detail: "tag points to another commit",
    });
    assert.equal(conflict.ok, true);
    assert.equal(conflict.value.state.tag, "needs_owner");
    assert.deepEqual(conflict.value.effects, [
      { kind: "escalate_step", stepKey: "release:push-tag", reason: "tag points to another commit" },
    ]);
  });

  // Why: guards that non-authoritative absence stays in reconciling within budget and escalates once exhausted,
  // preventing blind retries when an external system may still have applied the step.
  it("bounds non-authoritative reconciliation and escalates when budget is exhausted", () => {
    let state: StepState = {
      tag: "reconciling",
      stepKey: "pub:create-issue-1",
      retries: 0,
      maxRetries: 1,
      reconciles: 0,
      maxReconciles: 1,
      reason: "worker_crash",
    };

    const first = stepTransition(state, { type: "probe_absent_nonauth_or_unavailable", detail: "eventual" });
    assert.equal(first.ok, true);
    assert.equal(first.value.state.tag, "reconciling");
    state = first.value.state;

    const second = stepTransition(state, { type: "probe_absent_nonauth_or_unavailable", detail: "timeout" });
    assert.equal(second.ok, true);
    assert.equal(second.value.state.tag, "needs_owner");
  });

  // Why: guards that invalid events on terminal states are rejected rather than silently ignored.
  it("rejects events on a verified step", () => {
    const verified: StepState = {
      tag: "verified",
      stepKey: "release:push-tag",
      retries: 0,
      maxRetries: 1,
      reconciles: 0,
      maxReconciles: 1,
      externalRef: "refs/tags/v1.0.0",
    };
    const res = stepTransition(verified, { type: "dispatch_started" } satisfies StepEvent);
    assert.equal(res.ok, false);
    assert.equal(res.error.rejected, "invalid_transition");
  });
});

describe("domain-effects: operationTransition", () => {
  // Why: guards the operation lifecycle so partial application on denial or cancellation escalates to
  // needs_owner instead of silently refusing, while untouched operations refuse cleanly.
  it("refuses when nothing was applied and escalates to needs_owner when partial work exists", () => {
    const planned: OperationState = { tag: "planned", operationKey: "op-release-1" };
    const started = operationTransition(planned, { type: "dispatch_started" });
    assert.equal(started.ok, true);
    assert.equal(started.value.state.tag, "in_progress");

    const cleanCancel = operationTransition(started.value.state, {
      type: "item_cancelled",
      nothingApplied: true,
    } satisfies OperationEvent);
    assert.equal(cleanCancel.ok, true);
    assert.equal(cleanCancel.value.state.tag, "refused");

    const partialCancel = operationTransition(started.value.state, {
      type: "item_cancelled",
      nothingApplied: false,
    });
    assert.equal(partialCancel.ok, true);
    assert.equal(partialCancel.value.state.tag, "needs_owner");

    const resumed = operationTransition(partialCancel.value.state, {
      type: "owner_resolved",
      resolution: "retry",
    });
    assert.equal(resumed.ok, true);
    assert.equal(resumed.value.state.tag, "in_progress");

    const completed = operationTransition(resumed.value.state, { type: "all_steps_verified" });
    assert.equal(completed.ok, true);
    assert.equal(completed.value.state.tag, "complete");
  });
});

describe("domain-effects: planOperation, classifyProbe and nextStep", () => {
  // Why: guards stable node identity across plan revisions so re-planning never duplicates already-verified steps.
  it("preserves existing step receipts across plan revisions and picks the next actionable step", () => {
    const initial = planOperation(
      {
        operationKey: "op-pub-1",
        steps: [
          { stepKey: "node:t1", kind: "create_issue", target: "T1" },
          { stepKey: "node:t2", kind: "create_issue", target: "T2" },
        ],
      },
      null,
    );
    assert.equal(initial.steps.length, 2);
    const first = nextStep(initial);
    assert.equal(first.kind, "dispatch");
    assert.equal(first.step.stepKey, "node:t1");

    const [step0, step1] = initial.steps;
    assert.ok(step0 !== undefined && step1 !== undefined);
    // Mark step 1 verified, then revise the plan adding step 3.
    const verifiedFirst = {
      ...initial,
      steps: [
        {
          ...step0,
          state: {
            ...step0.state,
            tag: "verified" as const,
            externalRef: "ACH-101",
          },
        },
        step1,
      ],
    };

    const revised = planOperation(
      {
        operationKey: "op-pub-1",
        steps: [
          { stepKey: "node:t1", kind: "create_issue", target: "T1" },
          { stepKey: "node:t2", kind: "create_issue", target: "T2-updated" },
          { stepKey: "node:t3", kind: "create_relation", target: "T1->T2" },
        ],
      },
      verifiedFirst,
    );

    assert.equal(revised.steps[0]?.state.tag, "verified");
    const next = nextStep(revised);
    assert.equal(next.kind, "dispatch");
    assert.equal(next.step.stepKey, "node:t2");
  });

  // Why: guards probe classification so absence becomes authoritative only after the declared window elapses.
  it("classifies probe outcomes accurately", () => {
    assert.deepEqual(classifyProbe({ kind: "present_matching", externalRef: "tag:v1" }, 5_000, 1_000), {
      type: "probe_present_matching",
      externalRef: "tag:v1",
    });
    assert.deepEqual(classifyProbe({ kind: "present_conflicting", detail: "wrong sha" }, 5_000, 1_000), {
      type: "probe_present_conflicting",
      detail: "wrong sha",
    });
    assert.deepEqual(classifyProbe({ kind: "absent" }, 5_000, 2_000), {
      type: "probe_absent_nonauth_or_unavailable",
      detail: "absence_window_not_elapsed",
    });
    assert.deepEqual(classifyProbe({ kind: "absent" }, 5_000, 5_000), {
      type: "probe_absent_authoritative",
    });
    assert.deepEqual(classifyProbe({ kind: "unavailable", detail: "503" }, 5_000, 10_000), {
      type: "probe_absent_nonauth_or_unavailable",
      detail: "503",
    });
  });
});
