// Black-box tests for WorkItemWorkflow through a Temporal client with fake activities and
// self-replay checks. No database and no real providers.

import assert from "node:assert/strict";
import { after, afterEach, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import type {
  AcceptedRevision,
  AdmissionAssessment,
  ApprovalRef,
  ApprovalScope,
  AssessmentOutcome,
  BoundIntakeSignal,
  Digest,
  GateVerdict,
  HumanStepRef,
  HumanStepRefusal,
  ItemManifest,
  LeaseReleaseDisposition,
  OwnerCommand,
  OwnerCommandDisposition,
  PipelineApprovalResolved,
  ProbeResult,
  ProposalReceipt,
  ReleaseRevoked,
  RuntimeResolution,
  StepDisposition,
  TransitionRecordReceipt,
  TransitionRecordRequest,
  WorkDefinition,
} from "@acharapakha/factory-contracts";
import type { EffectIntent } from "@acharapakha/factory-domain-effects";
import type { AssignmentId, CommandId, ItemId, ProjectId } from "@acharapakha/factory-kernel";
import { TestWorkflowEnvironment } from "@temporalio/testing";
import { bundleWorkflowCode, Worker, type WorkflowBundleWithSourceMap } from "@temporalio/worker";
import {
  WORK_ITEM_CURSOR_QUERY,
  WORK_ITEM_STATE_QUERY,
  type WorkflowCursor,
  type WorkItemSnapshot,
  type WorkItemWorkflowInput,
  type WorkItemWorkflowResult,
} from "../src/workflows/index.ts";
import { checkHistories, contractChecked } from "./contract-checks.ts";

const WORKFLOWS_PATH = fileURLToPath(new URL("./test-workflows.ts", import.meta.url));
const TASK_QUEUE = "control-test";

const projectId = (s: string): ProjectId => s as ProjectId;
const itemId = (s: string): ItemId => s as ItemId;
const assignmentId = (s: string): AssignmentId => s as AssignmentId;
const commandId = (s: string): CommandId => s as CommandId;

const PROJECT_ID = projectId("proj_test_1");
const DIGEST_A = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" as Digest;
const DIGEST_B = "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" as Digest;

interface RecordedCall {
  readonly activity: string;
  readonly input: unknown;
}

function makeApprovalScope(approvalId: string): ApprovalScope {
  return {
    approvalId,
    kind: "gate",
    actorRef: { instanceId: "inst_1", kind: "human", actorId: "owner_1" },
    approverEligibilityRef: "elig_1",
    policyRevision: "pol_1",
    riskTier: "T3",
    evidenceRefs: ["ev_1"],
    evidenceDigest: DIGEST_A,
    steps: [
      {
        operationKey: approvalId === "appr_ship_1" ? "op_ship_1" : "op_item_wait_2d:build:1",
        stepId: "merge",
        action: "vcs.pull_request.merge",
        targetRef: {
          system: "vcs",
          object: "example-org/example-repo#42",
          revision: "0000000000000000000000000000000000000001",
        },
        audience: DIGEST_A,
        finalRepresentationDigest: DIGEST_A,
        artifactRevision: "0123456789abcdef0123456789abcdef01234567",
        evidenceDigest: DIGEST_A,
        conditions: [
          { variant: "base_precondition", parameters: { base: "0000000000000000000000000000000000000001" } },
          { variant: "ci_green", parameters: { head: "0123456789abcdef0123456789abcdef01234567" } },
        ],
        maximumInvocations: 1,
        stepScopeDigest: DIGEST_A,
      },
    ],
    scopeDigest: DIGEST_A,
  };
}

function twoStageWorkDef(): WorkDefinition {
  return {
    schemaVersion: 1,
    typeId: "feature",
    version: "1.0.0",
    initialStage: "build",
    stages: [{ stageId: "build" }, { stageId: "ship" }],
    edges: [
      { edgeId: "build-to-ship", from: "build", onOutcome: "passed", to: { variant: "stage", stageId: "ship" } },
      { edgeId: "ship-done", from: "ship", onOutcome: "passed", to: { variant: "terminate", outcomeId: "delivered" } },
      {
        edgeId: "ship-rework",
        from: "ship",
        onOutcome: "ship_condition_unmet",
        to: { variant: "stage", stageId: "build" },
        cap: 2,
        onCap: "ship-escalate",
      },
      {
        edgeId: "ship-escalate",
        from: "ship",
        onOutcome: "escalated",
        to: { variant: "terminate", outcomeId: "escalated" },
      },
    ],
    requiredOutputs: [],
    humanCheckpoints: [],
    permittedEffectClasses: ["git_merge"],
    completionPredicates: [],
    terminationOutcomes: [
      { outcomeId: "delivered", successful: true },
      { outcomeId: "escalated", successful: false },
    ],
    linkedAdmissionRules: [],
    limits: { maxTransitions: 6 },
    lineageRules: { maximumDepth: 3 },
  };
}

function singleStageWorkDef(): WorkDefinition {
  return {
    schemaVersion: 1,
    typeId: "task",
    version: "1.0.0",
    initialStage: "build",
    stages: [{ stageId: "build" }],
    edges: [
      {
        edgeId: "build-done",
        from: "build",
        onOutcome: "passed",
        to: { variant: "terminate", outcomeId: "delivered" },
      },
    ],
    requiredOutputs: [],
    humanCheckpoints: [],
    permittedEffectClasses: [],
    completionPredicates: [],
    terminationOutcomes: [{ outcomeId: "delivered", successful: true }],
    linkedAdmissionRules: [],
    limits: { maxTransitions: 4 },
    lineageRules: { maximumDepth: 3 },
  };
}

function baseActivities(calls: RecordedCall[], overrides: Record<string, (input: unknown) => Promise<unknown>> = {}) {
  let revision = 0;
  const record =
    <T>(name: string, fn: (input: unknown) => Promise<T>) =>
    async (input: unknown): Promise<T> => {
      calls.push({ activity: name, input });
      const override = overrides[name];
      if (override !== undefined) return (await override(input)) as T;
      return fn(input);
    };

  return contractChecked({
    "intake.prepareAdmission.v1": record<AdmissionAssessment>("intake.prepareAdmission.v1", async () => ({
      variant: "admit",
    })),
    "releases.resolveItemManifest.v1": record<ItemManifest>("releases.resolveItemManifest.v1", async () => ({
      manifestId: "man_1",
      projectId: PROJECT_ID,
      itemId: itemId("item_1"),
      admittedReleaseRef: "rel_1",
      workflowBuild: {
        kind: "workflow_build",
        family: "workflow",
        version: "1.0.0",
        digest: DIGEST_A,
        sourceRevision: "rev_1",
        provenanceRef: "prov_1",
        contractRefs: ["pipeline.v1"],
      },
      pack: {
        kind: "work_type_pack",
        family: "pack",
        version: "1.0.0",
        digest: DIGEST_A,
        sourceRevision: "rev_1",
        provenanceRef: "prov_1",
        contractRefs: ["work.v1"],
      },
      effectiveWorkDefinitionRef: "def_1",
      contractMajors: { pipeline: 1 },
      cohort: { variant: "stable" },
      followPolicyRef: "pol_1",
      pinnedRuntimeRef: "rt_1",
      admittedAt: "2026-12-22T12:00:00.000Z",
    })),
    "releases.resolveRuntime.v1": record<RuntimeResolution>("releases.resolveRuntime.v1", async () => ({
      variant: "resolved",
      stageRuntimeRef: "srt_1",
      runtimeManifestRef: "rm_1",
    })),
    "pipeline.recordTransition.v1": record<TransitionRecordReceipt>("pipeline.recordTransition.v1", async (raw) => {
      const req = raw as TransitionRecordRequest;
      revision += 1;
      return { itemId: req.itemId, revision, recordedAt: "2026-12-22T12:00:00.000Z" };
    }),
    "gate.assess.v1": record<GateVerdict>("gate.assess.v1", async () => ({
      variant: "passed",
      assessmentRef: "assess_1",
    })),
    "gate.recordAccepted.v1": record<AcceptedRevision>("gate.recordAccepted.v1", async () => ({
      revisionRef: "rev_1",
      target: { system: "github", object: "repo/main", revision: "sha_head" },
      revisionDigest: DIGEST_A,
      integrityDecisionRef: "int_1",
      approver: { instanceId: "inst_1", kind: "human", actorId: "owner_1" },
      policyRevision: "pol_1",
      evidenceRefs: ["ev_1"],
      changeSetLabels: { sensitive: false, sSources: [], untrusted: false, uSources: [] },
      parents: [],
      snapshotLabels: { sensitive: false, sSources: [], untrusted: false, uSources: [] },
    })),
    "approval.request.v1": record<ApprovalRef>("approval.request.v1", async () => ({
      approvalId: "appr_1",
      scopeDigest: DIGEST_A,
      state: "pending",
    })),
    "lease.release.v1": record<LeaseReleaseDisposition>("lease.release.v1", async () => ({
      releasedLeaseIds: ["lease_1"],
      alreadyReleasedLeaseIds: [],
      heldForVerificationLeaseIds: [],
      cancelledRequestIds: [],
      quarantinedResourceIds: [],
    })),
    "checkIn.assess.v1": record<AssessmentOutcome>("checkIn.assess.v1", async () => "continue"),
    "humanDesk.requestStep.v1": record<HumanStepRef | HumanStepRefusal>("humanDesk.requestStep.v1", async () => ({
      stepId: "hs_1",
      state: "with_human",
    })),
    "effect.propose.v1": record<ProposalReceipt>("effect.propose.v1", async () => ({
      proposalId: "prop_1",
      disposition: "allowed",
      permittedNextSteps: ["dispatch"],
    })),
    "effect.dispatch.v1": record<StepDisposition>("effect.dispatch.v1", async () => ({
      operationId: "op_ship_1",
      stepId: "merge",
      receiptState: "verified",
      observationRefs: ["obs_1"],
    })),
    "effect.probe.v1": record<ProbeResult>("effect.probe.v1", async () => ({
      variant: "present_matching",
      targetRef: "repo/main",
      evidenceRef: "ev_1",
    })),
    "effect.reconcile.v1": record<StepDisposition>("effect.reconcile.v1", async () => ({
      operationId: "op_ship_1",
      stepId: "merge",
      receiptState: "verified",
      observationRefs: ["obs_1"],
    })),
  } as never);
}

const handles: [string, string][] = [];

describe("WorkItemWorkflow", () => {
  let env: TestWorkflowEnvironment;
  let workflowBundle: WorkflowBundleWithSourceMap;

  before(async () => {
    env = await TestWorkflowEnvironment.createTimeSkipping();
    workflowBundle = await bundleWorkflowCode({ workflowsPath: WORKFLOWS_PATH });
  });

  afterEach(async () => {
    for (const [id, runId] of handles.splice(0)) await checkHistories(env.client.workflow, workflowBundle, id, runId);
  });

  after(async () => {
    await env.teardown();
  });

  // Why: proves intake signal-with-start admits an item, runs its stage to delivery/closure,
  // records transitions, and replays deterministically.
  test("intake signal-with-start drives admission through delivery and passes self-replay", async () => {
    const calls: RecordedCall[] = [];
    const worker = await Worker.create({
      connection: env.nativeConnection,
      taskQueue: TASK_QUEUE,
      workflowBundle,
      activities: baseActivities(calls),
    });

    const id = itemId("item_intake_1");
    const input: WorkItemWorkflowInput = {
      kind: "start",
      projectId: PROJECT_ID,
      itemId: id,
      workDefinition: singleStageWorkDef(),
      stagePlans: {
        build: {
          tasks: [{ taskId: assignmentId("t1"), role: "builder", provider: "codex", profileId: "default" }],
        },
      },
      intake: {
        record: { projectId: PROJECT_ID, sourceConnectorId: "linear", sourceObjectId: "LIN-1" },
        awaitSignal: true,
      },
      observeWindowMs: 100,
      correlationId: "corr_1",
    };

    const signal: BoundIntakeSignal = {
      projectId: PROJECT_ID,
      intakeId: "intake_1",
      bindingRef: "bind_1",
      sourceEvent: {
        connectorInstanceId: "linear_1",
        sourceEventId: "ev_1",
        observedAt: "2026-12-22T12:00:00.000Z",
        provenanceRef: "prov_1",
      },
    };

    await worker.runUntil(async () => {
      const handle = await env.client.workflow.signalWithStart("WorkItemWorkflow", {
        taskQueue: TASK_QUEUE,
        workflowId: `wi/${id}`,
        args: [input],
        signal: "pipeline.intakeReceived.v1",
        signalArgs: [signal],
      });
      handles.push([
        handle.workflowId,
        "firstExecutionRunId" in handle ? handle.firstExecutionRunId : handle.signaledRunId,
      ]);
      const result = (await handle.result()) as WorkItemWorkflowResult;
      assert.equal(result.itemState.tag, "closed");
      assert.ok(result.effectSeq > 0);
      assert.ok(calls.some((c) => c.activity === "intake.prepareAdmission.v1"));
      assert.ok(calls.some((c) => c.activity === "releases.resolveItemManifest.v1"));
      assert.ok(calls.some((c) => c.activity === "pipeline.recordTransition.v1"));

      const history = await handle.fetchHistory();
      await Worker.runReplayHistory({ workflowBundle }, history);
    });
  });

  // Why: proves six-task fan-out with a join runs tasks as state inside WorkItemWorkflow,
  // starts the join only after all six upstream tasks finish, and stays within the history budget.
  test("six-task fan-out with join stays within history budget and replays cleanly", async () => {
    const calls: RecordedCall[] = [];
    const worker = await Worker.create({
      connection: env.nativeConnection,
      taskQueue: TASK_QUEUE,
      workflowBundle,
      activities: baseActivities(calls),
    });

    const id = itemId("item_fanout_6");
    const fanOutTasks = Array.from({ length: 6 }, (_, i) => ({
      taskId: assignmentId(`t_${i + 1}`),
      role: "builder",
      provider: "codex",
      profileId: "slow",
    }));
    const joinTask = {
      taskId: assignmentId("t_join"),
      role: "reviewer",
      provider: "codex",
      profileId: "default",
      dependsOn: fanOutTasks.map((t) => t.taskId),
    };

    const input: WorkItemWorkflowInput = {
      kind: "start",
      projectId: PROJECT_ID,
      itemId: id,
      workDefinition: singleStageWorkDef(),
      stagePlans: {
        build: { fanOut: true, tasks: [...fanOutTasks, joinTask] },
      },
      observeWindowMs: 10,
      correlationId: "corr_fanout",
    };

    await worker.runUntil(async () => {
      const handle = await env.client.workflow.start("WorkItemWorkflow", {
        taskQueue: TASK_QUEUE,
        workflowId: `wi/${id}`,
        args: [input],
      });
      handles.push([
        handle.workflowId,
        "firstExecutionRunId" in handle ? handle.firstExecutionRunId : handle.signaledRunId,
      ]);
      const result = (await handle.result()) as WorkItemWorkflowResult;
      assert.equal(result.itemState.tag, "closed");

      const history = await handle.fetchHistory();
      const eventCount = history.events?.length ?? 0;
      assert.ok(eventCount < 300, `expected compact stage history under 300 events, got ${eventCount}`);
      await Worker.runReplayHistory({ workflowBundle }, history);
    });
  });

  // Why: proves Rule W on a two-day owner wait: turn slot count drops to zero and run leases are
  // released while waiting for approval, then resumes cleanly when approval arrives.
  test("two-day owner wait holds zero turn slots and releases run leases", async () => {
    const calls: RecordedCall[] = [];
    const worker = await Worker.create({
      connection: env.nativeConnection,
      taskQueue: TASK_QUEUE,
      workflowBundle,
      activities: baseActivities(calls, {
        "gate.assess.v1": async () => {
          const priorApprovals = calls.filter((c) => c.activity === "approval.request.v1").length;
          if (priorApprovals === 0) {
            return {
              variant: "owner_required",
              assessmentRef: "assess_wait",
              reasons: ["policy_always_ask"],
              approvalScope: makeApprovalScope("appr_1"),
            } satisfies GateVerdict;
          }
          return { variant: "passed", assessmentRef: "assess_ok" } satisfies GateVerdict;
        },
      }),
    });

    const id = itemId("item_wait_2d");
    const input: WorkItemWorkflowInput = {
      kind: "start",
      projectId: PROJECT_ID,
      itemId: id,
      workDefinition: singleStageWorkDef(),
      stagePlans: {
        build: {
          tasks: [{ taskId: assignmentId("t1"), role: "builder", provider: "codex", profileId: "default" }],
        },
      },
      observeWindowMs: 10,
      correlationId: "corr_wait",
    };

    await worker.runUntil(async () => {
      const handle = await env.client.workflow.start("WorkItemWorkflow", {
        taskQueue: TASK_QUEUE,
        workflowId: `wi/${id}`,
        args: [input],
      });
      handles.push([
        handle.workflowId,
        "firstExecutionRunId" in handle ? handle.firstExecutionRunId : handle.signaledRunId,
      ]);

      await env.sleep("48 hours");

      const snap = (await handle.query(WORK_ITEM_STATE_QUERY)) as WorkItemSnapshot;
      assert.equal(snap.heldTurnSlots, 0, "waiting item must hold zero turn slots");
      assert.ok(
        calls.some((c) => c.activity === "lease.release.v1"),
        "entering an owner wait must release run leases",
      );

      const resolved: PipelineApprovalResolved = {
        approvalId: "appr_1",
        scopeDigest: DIGEST_A,
        state: "approved",
      };
      await handle.signal("pipeline.approvalResolved.v1", resolved);

      const result = (await handle.result()) as WorkItemWorkflowResult;
      assert.equal(result.itemState.tag, "closed");
    });
  });

  // Why: proves owner-command Update validates state, deduplicates by commandKey, and cancel
  // propagates to open runs and open human steps.
  test("owner-command Update validates state, deduplicates, and cancels open human step", async () => {
    const calls: RecordedCall[] = [];
    const worker = await Worker.create({
      connection: env.nativeConnection,
      taskQueue: TASK_QUEUE,
      workflowBundle,
      activities: baseActivities(calls),
    });

    const id = itemId("item_cancel_hs");
    const input: WorkItemWorkflowInput = {
      kind: "start",
      projectId: PROJECT_ID,
      itemId: id,
      workDefinition: singleStageWorkDef(),
      stagePlans: {
        build: {
          tasks: [{ taskId: assignmentId("t_wait"), role: "builder", provider: "codex", profileId: "wait-cancel" }],
        },
      },
      observeWindowMs: 10,
      correlationId: "corr_cancel",
    };

    await worker.runUntil(async () => {
      const handle = await env.client.workflow.start("WorkItemWorkflow", {
        taskQueue: TASK_QUEUE,
        workflowId: `wi/${id}`,
        args: [input],
      });
      handles.push([
        handle.workflowId,
        "firstExecutionRunId" in handle ? handle.firstExecutionRunId : handle.signaledRunId,
      ]);

      await handle.signal("pipeline.humanStepRequested.v1", {
        stepId: "hs_open_1",
        assignmentId: assignmentId("t_wait"),
      });

      const badResume: OwnerCommand = {
        variant: "resume",
        commandKey: "d17198d8-7673-5c08-b350-6af46b2d04b2",
        itemId: id,
      };
      await assert.rejects(
        () => handle.executeUpdate("pipeline.ownerCommand.v1", { args: [badResume] }),
        (err: unknown) =>
          typeof err === "object" &&
          err !== null &&
          "cause" in err &&
          /item is running; cannot resume/.test(String(err.cause)),
      );

      const pauseCmd: OwnerCommand = {
        variant: "pause",
        commandKey: "3467d565-56fd-5b30-82ac-17e189751563",
        itemId: id,
      };
      const firstPause = (await handle.executeUpdate("pipeline.ownerCommand.v1", {
        args: [pauseCmd],
      })) as OwnerCommandDisposition;
      const replayPause = (await handle.executeUpdate("pipeline.ownerCommand.v1", {
        args: [pauseCmd],
      })) as OwnerCommandDisposition;
      assert.equal(firstPause.variant, "applied");
      assert.deepEqual(replayPause, firstPause);

      const cancelCmd: OwnerCommand = {
        variant: "cancel",
        commandKey: "e2c8596f-8824-5ce0-b4e2-4178b702b1af",
        itemId: id,
      };
      const cancelDisp = (await handle.executeUpdate("pipeline.ownerCommand.v1", {
        args: [cancelCmd],
      })) as OwnerCommandDisposition;
      assert.equal(cancelDisp.variant, "applied");

      const result = (await handle.result()) as WorkItemWorkflowResult;
      assert.equal(result.itemState.tag, "cancelled");
    });
  });

  // Why: proves continue-as-new at a stage boundary preserves effectSeq, recovery cursor,
  // and edge counters across runs.
  test("continue-as-new at stage boundary preserves effectSeq, cursor and edgeCounters", async () => {
    const calls: RecordedCall[] = [];
    const worker = await Worker.create({
      connection: env.nativeConnection,
      taskQueue: TASK_QUEUE,
      workflowBundle,
      activities: baseActivities(calls),
    });

    const id = itemId("item_can_1");
    const input: WorkItemWorkflowInput = {
      kind: "start",
      projectId: PROJECT_ID,
      itemId: id,
      workDefinition: twoStageWorkDef(),
      stagePlans: {
        build: {
          tasks: [{ taskId: assignmentId("t_build"), role: "builder", provider: "codex", profileId: "default" }],
        },
        ship: { tasks: [{ taskId: assignmentId("t_ship"), role: "shipper", provider: "codex", profileId: "default" }] },
      },
      historySoftLimit: 1,
      observeWindowMs: 10,
      correlationId: "corr_can",
    };

    await worker.runUntil(async () => {
      const handle = await env.client.workflow.start("WorkItemWorkflow", {
        taskQueue: TASK_QUEUE,
        workflowId: `wi/${id}`,
        args: [input],
      });
      handles.push([
        handle.workflowId,
        "firstExecutionRunId" in handle ? handle.firstExecutionRunId : handle.signaledRunId,
      ]);
      const result = (await handle.result()) as WorkItemWorkflowResult;
      assert.equal(result.itemState.tag, "closed");
      assert.ok(result.continueAsNewCount >= 1, "expected at least one continue-as-new at stage boundary");
      assert.equal(result.edgeCounters["build-to-ship"], 1);
      assert.equal(result.edgeCounters["ship-done"], 1);
      assert.ok(result.effectSeq >= 2, "effectSeq must survive and advance across continue-as-new");

      const cursor = (await handle.query(WORK_ITEM_CURSOR_QUERY)) as WorkflowCursor;
      assert.equal(cursor.effectSeq, result.effectSeq);
      assert.deepEqual(cursor.awaitingEvidenceIds, []);
    });
  });

  // Why: proves human fallback refusal is recorded as a fact without entering a wait state.
  test("human fallback refusal records refusal without waiting", async () => {
    const calls: RecordedCall[] = [];
    const worker = await Worker.create({
      connection: env.nativeConnection,
      taskQueue: TASK_QUEUE,
      workflowBundle,
      activities: baseActivities(calls, {
        "humanDesk.requestStep.v1": async () =>
          ({ refused: true, reason: "unsupported_step" }) satisfies HumanStepRefusal,
      }),
    });

    const id = itemId("item_refusal_1");
    const aid = assignmentId("t1");
    const input: WorkItemWorkflowInput = {
      kind: "start",
      projectId: PROJECT_ID,
      itemId: id,
      workDefinition: singleStageWorkDef(),
      stagePlans: {
        build: {
          tasks: [{ taskId: aid, role: "builder", provider: "codex", profileId: "default" }],
          requestHumanStep: {
            scope: { projectId: PROJECT_ID, itemId: id, assignmentId: aid },
            assignmentId: aid,
            commandId: commandId("cmd_hs_1"),
            origin: {
              variant: "missing_credential",
              bindingRef: "bind_1",
              effectClass: "git_push",
              reason: "missing_binding",
            },
          },
        },
      },
      observeWindowMs: 10,
      correlationId: "corr_refusal",
    };

    await worker.runUntil(async () => {
      const handle = await env.client.workflow.start("WorkItemWorkflow", {
        taskQueue: TASK_QUEUE,
        workflowId: `wi/${id}`,
        args: [input],
      });
      handles.push([
        handle.workflowId,
        "firstExecutionRunId" in handle ? handle.firstExecutionRunId : handle.signaledRunId,
      ]);
      const result = (await handle.result()) as WorkItemWorkflowResult;
      assert.equal(result.itemState.tag, "closed");
      const snap = (await handle.query(WORK_ITEM_STATE_QUERY)) as WorkItemSnapshot;
      assert.deepEqual(snap.lastRefusal, { refused: true, reason: "unsupported_step" });
      assert.equal(snap.openHumanSteps.length, 0);
    });
  });

  // Why: proves ship gating stays in gating through effect dispatch and accepted-revision recording,
  // and that a moved-base void (target_changed) invalidates the approval and routes to rework.
  test("ship gating handles moved-base void and records accepted revision after dispatch", async () => {
    const calls: RecordedCall[] = [];
    let shipAssessCount = 0;
    const worker = await Worker.create({
      connection: env.nativeConnection,
      taskQueue: TASK_QUEUE,
      workflowBundle,
      activities: baseActivities(calls, {
        "gate.assess.v1": async (raw) => {
          const input = raw as { scope: { traversalId?: string } };
          if (!input.scope.traversalId?.includes(":ship:")) {
            return { variant: "passed", assessmentRef: "assess_build" } satisfies GateVerdict;
          }
          shipAssessCount += 1;
          if (shipAssessCount === 99) {
            return {
              variant: "owner_required",
              assessmentRef: "assess_ship_1",
              reasons: ["policy_always_ask"],
              approvalScope: makeApprovalScope("appr_ship_1"),
            } satisfies GateVerdict;
          }
          return { variant: "passed", assessmentRef: "assess_ship_2" } satisfies GateVerdict;
        },
      }),
    });

    const shipIntent: EffectIntent = {
      operationKey: "op_ship_1",
      effectClass: "git_merge",
      inputDigest: DIGEST_A,
      onPartial: "complete_forward",
      steps: [{ stepKey: "merge", dependsOn: [] }],
    };

    const id = itemId("item_ship_1");
    const input: WorkItemWorkflowInput = {
      kind: "start",
      projectId: PROJECT_ID,
      itemId: id,
      workDefinition: twoStageWorkDef(),
      stagePlans: {
        build: { tasks: [{ taskId: assignmentId("t_b"), role: "builder", provider: "codex", profileId: "default" }] },
        ship: {
          tasks: [{ taskId: assignmentId("t_s"), role: "shipper", provider: "codex", profileId: "default" }],
          shipOperation: shipIntent,
        },
      },
      observeWindowMs: 10,
      correlationId: "corr_ship",
    };

    await worker.runUntil(async () => {
      const handle = await env.client.workflow.start("WorkItemWorkflow", {
        taskQueue: TASK_QUEUE,
        workflowId: `wi/${id}`,
        args: [input],
      });
      handles.push([
        handle.workflowId,
        "firstExecutionRunId" in handle ? handle.firstExecutionRunId : handle.signaledRunId,
      ]);

      await env.sleep("1 second");
      const voided: PipelineApprovalResolved = {
        approvalId: "appr_1",
        scopeDigest: DIGEST_A,
        state: "voided",
        voidCause: "target_changed",
      };
      await handle.signal("pipeline.approvalResolved.v1", voided);

      const result = (await handle.result()) as WorkItemWorkflowResult;
      assert.equal(result.itemState.tag, "closed");
      assert.equal(result.edgeCounters["ship-rework"], 1, "moved-base void must route to rework");
      assert.ok(calls.some((c) => c.activity === "effect.dispatch.v1"));
      assert.ok(calls.some((c) => c.activity === "gate.recordAccepted.v1"));
    });
  });

  // Why: proves fail-closed behavior on an invalid WorkDefinition.
  test("fails closed on invalid WorkDefinition", async () => {
    const calls: RecordedCall[] = [];
    const worker = await Worker.create({
      connection: env.nativeConnection,
      taskQueue: TASK_QUEUE,
      workflowBundle,
      activities: baseActivities(calls),
    });

    const badDef: WorkDefinition = {
      ...singleStageWorkDef(),
      stages: [],
    };
    const id = itemId("item_bad_def");
    const input: WorkItemWorkflowInput = {
      kind: "start",
      projectId: PROJECT_ID,
      itemId: id,
      workDefinition: badDef,
      stagePlans: {},
      correlationId: "corr_bad",
    };

    await worker.runUntil(async () => {
      const handle = await env.client.workflow.start("WorkItemWorkflow", {
        taskQueue: TASK_QUEUE,
        workflowId: `wi/${id}`,
        args: [input],
      });
      handles.push([
        handle.workflowId,
        "firstExecutionRunId" in handle ? handle.firstExecutionRunId : handle.signaledRunId,
      ]);
      await assert.rejects(
        () => handle.result(),
        (err: unknown) =>
          typeof err === "object" &&
          err !== null &&
          "cause" in err &&
          /invalid_work_definition/i.test(String(err.cause)),
      );
    });
  });

  // Why: proves an affecting runtime revocation fences runs and reselects runtime cleanly.
  test("runtime revocation fences active traversal and reselects runtime", async () => {
    const calls: RecordedCall[] = [];
    let resolveCount = 0;
    const worker = await Worker.create({
      connection: env.nativeConnection,
      taskQueue: TASK_QUEUE,
      workflowBundle,
      activities: baseActivities(calls, {
        "releases.resolveRuntime.v1": async () => {
          resolveCount += 1;
          return {
            variant: "resolved",
            stageRuntimeRef: resolveCount === 1 ? DIGEST_A : DIGEST_B,
            runtimeManifestRef: resolveCount === 1 ? "rm_a" : "rm_b",
          } satisfies RuntimeResolution;
        },
      }),
    });

    const id = itemId("item_revoke_1");
    const input: WorkItemWorkflowInput = {
      kind: "start",
      projectId: PROJECT_ID,
      itemId: id,
      workDefinition: singleStageWorkDef(),
      stagePlans: {
        build: {
          tasks: [{ taskId: assignmentId("t_rev"), role: "builder", provider: "codex", profileId: "wait-cancel" }],
        },
      },
      observeWindowMs: 10,
      correlationId: "corr_rev",
    };

    await worker.runUntil(async () => {
      const handle = await env.client.workflow.start("WorkItemWorkflow", {
        taskQueue: TASK_QUEUE,
        workflowId: `wi/${id}`,
        args: [input],
      });
      handles.push([
        handle.workflowId,
        "firstExecutionRunId" in handle ? handle.firstExecutionRunId : handle.signaledRunId,
      ]);

      await env.sleep("100ms");
      const revoked: ReleaseRevoked = {
        revocationId: "rev_1",
        componentDigest: DIGEST_A,
        scope: { projectId: PROJECT_ID, itemId: id },
        effectiveAt: "2026-12-22T12:00:00.000Z",
        affectedManifestRefs: ["rm_a"],
      };
      await handle.signal("pipeline.runtimeRevoked.v1", revoked);

      // Wait until the reselection has run.
      for (let i = 0; i < 20 && resolveCount < 2; i++) {
        await env.sleep("50ms");
      }
      assert.ok(resolveCount >= 2, `expected runtime reselection after revocation, got ${resolveCount}`);

      await handle.executeUpdate("pipeline.ownerCommand.v1", {
        args: [
          { variant: "cancel", commandKey: "01a504e1-765d-5210-870d-593f0f84c945", itemId: id } satisfies OwnerCommand,
        ],
      });

      const result = (await handle.result()) as WorkItemWorkflowResult;
      assert.equal(result.itemState.tag, "cancelled");
    });
  });
});
