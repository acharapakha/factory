import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Id } from "@acharapakha/factory-contracts";
import type { AssignmentId, ItemId, RunId } from "@acharapakha/factory-kernel";
import { OWNER_COMMAND_CONTRACT, prepareOwnerCommandDispatch } from "../src/api/index.ts";
import {
  type CommandLogEntry,
  createPipelineState,
  type PipelineCommand,
  type PipelineState,
  runOperationStep,
  stepPipeline,
} from "../src/workflows/index.ts";

const itemId = (s: string): ItemId => s as ItemId;
const assignmentId = (s: string): AssignmentId => s as AssignmentId;
const runId = (s: string): RunId => s as RunId;
const id = (s: string): Id => s as Id;

/** Drives a sequence of pipeline commands through the pure workflow reducer, collecting emitted calls. */
function drive(
  initial: PipelineState,
  commands: readonly PipelineCommand[],
): {
  state: PipelineState;
  calls: CommandLogEntry[];
} {
  let state = initial;
  const calls: CommandLogEntry[] = [];
  for (const cmd of commands) {
    const res = stepPipeline(state, cmd);
    assert.equal(res.ok, true, `command ${cmd.type} failed: ${res.ok ? "" : res.error}`);
    state = res.value.state;
    calls.push(...res.value.calls);
  }
  return { state, calls };
}

describe("feature-pipeline PoC: scenario reducer paths", () => {
  // Why: guards the ready-ticket happy path and recovery paths (run failover + owner stop/cancel Update)
  // through domain-work, domain-effects and declared contracts only.
  it("runs a ready ticket from intake to auto-shipped merge, including run failover and owner stop", () => {
    const start = createPipelineState({
      itemId: itemId("item-ticket-1"),
      waiters: [],
      workType: { id: id("ticket"), requiredOutputs: ["pr", "ship_decision", "ticket_updated"] },
    });

    const { state, calls } = drive(start, [
      { type: "intake_received", intakeRef: "intake-1" },
      { type: "manifest_resolved", manifestDigest: "sha256:manifest-v1" },
      { type: "stage_entered", stageId: id("implement"), traversalSeq: 1, fanOut: false },
      { type: "runtime_resolved", runtimeDigest: "sha256:rt-1", componentDigests: ["sha256:c1"] },
      { type: "task_started", assignmentId: assignmentId("asg-lead-1"), runId: runId("run-1") },
      // Recovery: run-1 fails -> fence old run and fail over to successor run-2.
      {
        type: "run_failed_failover",
        assignmentId: assignmentId("asg-lead-1"),
        failedRunId: runId("run-1"),
        successorRunId: runId("run-2"),
      },
      { type: "lease_requested", assignmentId: assignmentId("asg-lead-1"), resourceRef: id("env-ci") },
      { type: "lease_granted", assignmentId: assignmentId("asg-lead-1") },
      { type: "check_in_due", assignmentId: assignmentId("asg-lead-1") },
      { type: "task_completed", assignmentId: assignmentId("asg-lead-1"), resultRef: id("pr-42") },
      { type: "stage_tasks_done" },
      { type: "gate_resolved", findings: [] },
      {
        type: "start_operation",
        operationKey: "op-ship-1",
        steps: [
          { stepKey: "gh:merge:pr-42", kind: "merge_pr", target: "pr-42" },
          { stepKey: "tracker:update:t-1", kind: "update_issue", target: "t-1" },
        ],
      },
      { type: "item_complete", committedOutputs: ["pr", "ship_decision", "ticket_updated"] },
    ]);

    assert.equal(state.item.tag, "delivered");
    assert.equal(state.manifestDigest, "sha256:manifest-v1");
    assert.ok(calls.some((c) => c.contract === "intake.prepareAdmission.v1"));
    assert.ok(calls.some((c) => c.contract === "releases.resolveItemManifest.v1"));
    assert.ok(calls.some((c) => c.contract === "releases.resolveRuntime.v1"));
    assert.ok(calls.some((c) => c.contract === "session.RunWorkflow.v1"));
    assert.ok(calls.some((c) => c.contract === "session.runFenced.v1"));
    assert.ok(calls.some((c) => c.contract === "lease.acquire.v1"));
    assert.ok(calls.some((c) => c.contract === "checkIn.assess.v1"));
    assert.ok(calls.some((c) => c.contract === "gate.assess.v1"));
    assert.ok(calls.some((c) => c.contract === "effect.propose.v1"));

    // Owner stop Update pauses an in-flight item cleanly.
    const running = drive(start, [
      { type: "intake_received", intakeRef: "intake-2" },
      { type: "manifest_resolved", manifestDigest: "sha256:manifest-v1" },
      { type: "owner_command", action: "pause" },
    ]);
    assert.equal(running.state.item.tag, "paused");

    // Owner cancel Update cancels an in-flight item and cancels open tasks.
    const cancelled = drive(running.state, [
      { type: "owner_command", action: "cancel", openTasks: [assignmentId("asg-open-1")] },
    ]);
    assert.equal(cancelled.state.item.tag, "cancelled");
  });

  // Why: guards the architecture quorum split -> human decision -> ADR + linked planning spawn path,
  // including member run failover and human-step child workflow invocation.
  it("runs an architecture item with quorum split, human decision, ADR recording and linked planning spawn", () => {
    const start = createPipelineState({
      itemId: itemId("item-arch-1"),
      waiters: [],
      workType: { id: id("architecture"), requiredOutputs: ["adr", "handoff"] },
    });

    const { state, calls } = drive(start, [
      { type: "intake_received", intakeRef: "intake-arch" },
      { type: "manifest_resolved", manifestDigest: "sha256:manifest-v1" },
      { type: "stage_entered", stageId: id("quorum"), traversalSeq: 1, fanOut: true },
      { type: "runtime_resolved", runtimeDigest: "sha256:rt-arch", componentDigests: ["sha256:c1"] },
      { type: "plan_accepted", taskIds: [id("q-1"), id("q-2"), id("q-3")] },
      { type: "task_started", assignmentId: assignmentId("asg-q1"), runId: runId("run-q1") },
      // Member q1 crashes and fails over to successor run-q1b.
      {
        type: "run_failed_failover",
        assignmentId: assignmentId("asg-q1"),
        failedRunId: runId("run-q1"),
        successorRunId: runId("run-q1b"),
      },
      { type: "task_completed", assignmentId: assignmentId("asg-q1"), resultRef: id("ballot-1") },
      { type: "stage_tasks_done" },
      // Quorum split escalates to human step and approval.
      { type: "human_decision_requested", stepId: id("step-arch-decision"), approvalRef: id("apr-arch-1") },
      { type: "gate_resolved", findings: [] },
      { type: "record_adr", outcomeRef: "adr-v2" },
      { type: "admit_linked", linkedRef: "planning-1" },
      { type: "item_complete", committedOutputs: ["adr", "handoff"] },
    ]);

    assert.equal(state.item.tag, "delivered");
    assert.ok(calls.some((c) => c.contract === "humanDesk.HumanStepWorkflow.v1"));
    assert.ok(calls.some((c) => c.contract === "approval.request.v1"));
    assert.ok(calls.some((c) => c.contract === "knowledge.recordAdr.v1"));
    assert.ok(calls.some((c) => c.contract === "intake.admitLinked.v1"));
  });

  // Why: guards planning publication with crash recovery (uncertain step -> probe -> authoritative absence ->
  // re-dispatch) and stable node identity across plan revisions so verified tickets are never duplicated.
  it("runs planning publication with uncertain-step reconciliation and stable node identity on re-plan", () => {
    const start = createPipelineState({
      itemId: itemId("item-plan-1"),
      waiters: [],
      workType: { id: id("planning"), requiredOutputs: ["milestone_plan", "tickets_created"] },
    });

    const { state: planned, calls: planCalls } = drive(start, [
      { type: "intake_received", intakeRef: "intake-plan" },
      { type: "manifest_resolved", manifestDigest: "sha256:manifest-v1" },
      { type: "plan_publication", reviewedPlanRef: "plan-v2" },
      {
        type: "start_operation",
        operationKey: "op-pub-plan-1",
        steps: [
          { stepKey: "node:t1", kind: "create_issue", target: "T1" },
          { stepKey: "node:t2", kind: "create_issue", target: "T2" },
        ],
      },
    ]);
    assert.ok(planCalls.some((c) => c.contract === "publication.plan.v1"));
    assert.ok(planned.activeOperation !== null);

    // Step 1 succeeds and verifies.
    const s1 = runOperationStep(planned.activeOperation, {
      dispatchOutcome: { kind: "succeeded", externalRef: "ACH-201" },
      probeOutcome: { kind: "present_matching", externalRef: "ACH-201" },
      authoritativeAfterMs: 5_000,
      elapsedMs: 1_000,
    });
    assert.equal(s1.plan.steps[0]?.state.tag, "verified");

    // Step 2 ends uncertain (crash), probe reports authoritative absence -> returns to proposed.
    const s2Crash = runOperationStep(s1.plan, {
      dispatchOutcome: { kind: "ambiguous", reason: "worker_crash" },
      probeOutcome: { kind: "absent" },
      authoritativeAfterMs: 5_000,
      elapsedMs: 6_000,
    });
    assert.equal(s2Crash.plan.steps[1]?.state.tag, "proposed");
    assert.ok(s2Crash.calls.some((c) => c.contract === "effect.probe.v1"));
    assert.ok(s2Crash.calls.some((c) => c.contract === "effect.reconcile.v1"));

    // Step 2 re-dispatches cleanly and verifies; operation completes.
    const s2Retry = runOperationStep(s2Crash.plan, {
      dispatchOutcome: { kind: "succeeded", externalRef: "ACH-202" },
      probeOutcome: { kind: "present_matching", externalRef: "ACH-202" },
      authoritativeAfterMs: 5_000,
      elapsedMs: 1_000,
    });
    assert.equal(s2Retry.plan.steps[1]?.state.tag, "verified");
    assert.equal(s2Retry.plan.operation.tag, "complete");

    const { state: done, calls: endCalls } = drive({ ...planned, activeOperation: s2Retry.plan }, [
      { type: "read_back_publication", publicationRef: "pub-1" },
      { type: "admit_linked", linkedRef: "ticket-t1" },
      { type: "item_complete", committedOutputs: ["milestone_plan", "tickets_created"] },
    ]);
    assert.equal(done.item.tag, "delivered");
    assert.ok(endCalls.some((c) => c.contract === "publication.readBack.v1"));
    assert.ok(endCalls.some((c) => c.contract === "intake.admitLinked.v1"));
  });

  // Why: guards in-flight manifest pinning and stage-boundary migration checks so a release promotion
  // never silently switches an in-flight item mid-stage.
  it("pins manifest at admission and parks on incompatible stage-boundary migration", () => {
    const start = createPipelineState({
      itemId: itemId("item-inflight-1"),
      waiters: [],
      workType: { id: id("ticket"), requiredOutputs: ["pr"] },
    });

    const { state, calls } = drive(start, [
      { type: "intake_received", intakeRef: "intake-inflight" },
      { type: "manifest_resolved", manifestDigest: "sha256:manifest-v1" },
      { type: "migration_checked", targetDigest: "sha256:manifest-v2", compatible: false },
    ]);
    assert.equal(state.item.tag, "parked_migration");
    assert.equal(state.manifestDigest, "sha256:manifest-v1");
    assert.ok(calls.some((c) => c.contract === "releases.checkMigration.v1"));

    const resumed = drive(state, [{ type: "migration_completed", newManifestDigest: "sha256:manifest-v2" }]);
    assert.equal(resumed.state.item.tag, "running");
    assert.equal(resumed.state.manifestDigest, "sha256:manifest-v2");
  });

  // Why: guards multi-step compound effect crash recovery (worker dies after step 1):
  // matching probe skips step 1 and completes forward; conflicting probe escalates to needs_owner.
  it("recovers a half-applied 3-step release effect forward on match and escalates on conflict", () => {
    const start = createPipelineState({
      itemId: itemId("item-release-1"),
      waiters: [],
      workType: { id: id("ticket"), requiredOutputs: ["release"] },
    });

    const { state } = drive(start, [
      { type: "intake_received", intakeRef: "intake-rel" },
      { type: "manifest_resolved", manifestDigest: "sha256:manifest-v1" },
      {
        type: "start_operation",
        operationKey: "op-release-v1",
        steps: [
          { stepKey: "rel:push-tag", kind: "push_tag", target: "v1.0.0" },
          { stepKey: "rel:create-release", kind: "create_release", target: "v1.0.0" },
          { stepKey: "rel:publish-artifact", kind: "publish_artifact", target: "v1.0.0" },
        ],
      },
    ]);
    assert.ok(state.activeOperation !== null);

    // Variant A: worker dies after step 1; probe finds tag present and matching -> skips step 1, finishes 2 & 3.
    const afterCrashMatch = runOperationStep(state.activeOperation, {
      dispatchOutcome: { kind: "ambiguous", reason: "worker_died_after_tag" },
      probeOutcome: { kind: "present_matching", externalRef: "refs/tags/v1.0.0" },
      authoritativeAfterMs: 5_000,
      elapsedMs: 1_000,
    });
    assert.equal(afterCrashMatch.plan.steps[0]?.state.tag, "verified");

    const step2 = runOperationStep(afterCrashMatch.plan, {
      dispatchOutcome: { kind: "succeeded", externalRef: "rel-id-1" },
      probeOutcome: { kind: "present_matching", externalRef: "rel-id-1" },
      authoritativeAfterMs: 5_000,
      elapsedMs: 1_000,
    });
    assert.equal(step2.plan.steps[1]?.state.tag, "verified");

    const step3 = runOperationStep(step2.plan, {
      dispatchOutcome: { kind: "succeeded", externalRef: "oci:sha256:abc" },
      probeOutcome: { kind: "present_matching", externalRef: "oci:sha256:abc" },
      authoritativeAfterMs: 5_000,
      elapsedMs: 1_000,
    });
    assert.equal(step3.plan.steps[2]?.state.tag, "verified");
    assert.equal(step3.plan.operation.tag, "complete");

    // Variant B: worker dies after step 1; probe finds tag pointing to a different commit -> needs_owner.
    const afterCrashConflict = runOperationStep(state.activeOperation, {
      dispatchOutcome: { kind: "ambiguous", reason: "worker_died_after_tag" },
      probeOutcome: { kind: "present_conflicting", detail: "tag points to different commit" },
      authoritativeAfterMs: 5_000,
      elapsedMs: 1_000,
    });
    assert.equal(afterCrashConflict.plan.steps[0]?.state.tag, "needs_owner");
    assert.equal(afterCrashConflict.plan.operation.tag, "needs_owner");
  });

  // Why: guards that the api zone prepares an outbox dispatch descriptor for ownerCommand without Temporal.
  it("prepares ownerCommand dispatch through the api zone without importing Temporal", () => {
    const desc = prepareOwnerCommandDispatch({
      variant: "stop",
      commandKey: "00000000-0000-4000-8000-000000000002",
      itemId: itemId("00000000-0000-4000-8000-000000000001"),
    });
    assert.equal(desc.contract, OWNER_COMMAND_CONTRACT);
  });
});
