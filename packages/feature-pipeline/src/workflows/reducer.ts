// Pure workflow reducer for feature-pipeline: interprets domain-work and domain-effects
// transitions and emits typed Temporal contract calls for WorkItemWorkflow to execute.

import type { Id } from "@acharapakha/factory-contracts";
import {
  classifyProbe,
  type EffectStepSpec,
  nextStep,
  type OperationPlan,
  operationTransition,
  type ProbeResult,
  planOperation,
  stepTransition,
} from "@acharapakha/factory-domain-effects";
import {
  type ItemState,
  itemTransition,
  type StageState,
  stageTransition,
  type TaskState,
  taskTransition,
  type WorkTypeRef,
} from "@acharapakha/factory-domain-work";
import { type AssignmentId, err, type ItemId, ok, type Result, type RunId } from "@acharapakha/factory-kernel";
import type { ActivityName, CancelName, ChildName, SignalName } from "./generated/calls.ts";

export type ContractName = ActivityName | ChildName | SignalName | CancelName;

export interface CommandLogEntry {
  readonly kind: "activity" | "child" | "signal" | "cancel";
  readonly contract: ContractName;
  readonly target?: string;
  readonly payload: Readonly<Record<string, unknown>>;
}

export interface PipelineInit {
  readonly itemId: ItemId;
  readonly waiters: readonly ItemId[];
  readonly workType: WorkTypeRef;
}

export interface PipelineState {
  readonly item: ItemState;
  readonly manifestDigest: string | null;
  readonly stage: StageState | null;
  readonly tasks: Readonly<Record<string, TaskState>>;
  readonly activeOperation: OperationPlan | null;
}

export type PipelineCommand =
  | { readonly type: "intake_received"; readonly intakeRef: string }
  | { readonly type: "manifest_resolved"; readonly manifestDigest: string }
  | { readonly type: "stage_entered"; readonly stageId: Id; readonly traversalSeq: number; readonly fanOut: boolean }
  | {
      readonly type: "runtime_resolved";
      readonly runtimeDigest: string;
      readonly componentDigests: readonly string[];
    }
  | { readonly type: "plan_accepted"; readonly taskIds: readonly Id[] }
  | { readonly type: "task_started"; readonly assignmentId: AssignmentId; readonly runId: RunId }
  | {
      readonly type: "run_failed_failover";
      readonly assignmentId: AssignmentId;
      readonly failedRunId: RunId;
      readonly successorRunId: RunId;
    }
  | { readonly type: "lease_requested"; readonly assignmentId: AssignmentId; readonly resourceRef: Id }
  | { readonly type: "lease_granted"; readonly assignmentId: AssignmentId }
  | { readonly type: "check_in_due"; readonly assignmentId: AssignmentId }
  | { readonly type: "task_completed"; readonly assignmentId: AssignmentId; readonly resultRef: Id }
  | { readonly type: "stage_tasks_done" }
  | { readonly type: "human_decision_requested"; readonly stepId: Id; readonly approvalRef: Id }
  | { readonly type: "human_step_cancelled"; readonly stepId: Id }
  | { readonly type: "gate_resolved"; readonly findings: readonly Id[] }
  | { readonly type: "record_adr"; readonly outcomeRef: string }
  | { readonly type: "plan_publication"; readonly reviewedPlanRef: string }
  | { readonly type: "read_back_publication"; readonly publicationRef: string }
  | { readonly type: "admit_linked"; readonly linkedRef: string }
  | { readonly type: "redirect_message"; readonly assignmentId: AssignmentId }
  | { readonly type: "check_divergence" }
  | { readonly type: "migration_checked"; readonly targetDigest: string; readonly compatible: boolean }
  | { readonly type: "migration_completed"; readonly newManifestDigest: string }
  | { readonly type: "start_operation"; readonly operationKey: string; readonly steps: readonly EffectStepSpec[] }
  | {
      readonly type: "owner_command";
      readonly action: "pause" | "resume" | "cancel";
      readonly openTasks?: readonly AssignmentId[];
    }
  | { readonly type: "item_complete"; readonly committedOutputs: readonly string[] };

export interface PipelineStepResult {
  readonly state: PipelineState;
  readonly calls: readonly CommandLogEntry[];
}

export function createPipelineState(init: PipelineInit): PipelineState {
  return {
    item: {
      tag: "ready",
      itemId: init.itemId,
      waiters: init.waiters,
      workType: init.workType,
    },
    manifestDigest: null,
    stage: null,
    tasks: {},
    activeOperation: null,
  };
}

/**
 * Pure workflow reducer step: delegates lifecycle rules to domain-work and operation planning
 * to domain-effects, returning the updated state and the declared contracts to invoke.
 */
export function stepPipeline(state: PipelineState, command: PipelineCommand): Result<PipelineStepResult, string> {
  switch (command.type) {
    case "intake_received": {
      const next = itemTransition(state.item, { type: "pipeline_started" });
      if (!next.ok) return err(`item rejected pipeline_started in ${state.item.tag}`);
      return ok({
        state: { ...state, item: next.value.state },
        calls: [
          {
            kind: "activity",
            contract: "intake.prepareAdmission.v1",
            payload: { intakeRef: command.intakeRef },
          },
          {
            kind: "activity",
            contract: "releases.resolveItemManifest.v1",
            payload: { itemId: state.item.itemId },
          },
        ],
      });
    }

    case "manifest_resolved":
      return ok({
        state: { ...state, manifestDigest: command.manifestDigest },
        calls: [],
      });

    case "stage_entered": {
      const pending: StageState = {
        tag: "pending",
        traversal: { itemId: state.item.itemId, stageId: command.stageId, traversalSeq: command.traversalSeq },
        fanOut: command.fanOut,
        previousRuntimeDigest:
          state.stage !== null && "runtimeDigest" in state.stage ? state.stage.runtimeDigest : null,
      };
      const entered = stageTransition(pending, { type: "stage_entered" });
      if (!entered.ok) return err("stage rejected stage_entered");
      return ok({
        state: { ...state, stage: entered.value.state },
        calls: [
          {
            kind: "activity",
            contract: "releases.resolveRuntime.v1",
            payload: { stageId: command.stageId, manifestDigest: state.manifestDigest },
          },
        ],
      });
    }

    case "runtime_resolved": {
      if (state.stage === null) return err("no active stage");
      const resolved = stageTransition(state.stage, {
        type: "runtime_resolved",
        runtimeDigest: command.runtimeDigest,
        componentDigests: command.componentDigests,
      });
      if (!resolved.ok) return err(`stage rejected runtime_resolved in ${state.stage.tag}`);
      return ok({
        state: { ...state, stage: resolved.value.state },
        calls: [],
      });
    }

    case "plan_accepted": {
      if (state.stage === null) return err("no active stage");
      const accepted = stageTransition(state.stage, { type: "plan_accepted", taskIds: command.taskIds });
      if (!accepted.ok) return err(`stage rejected plan_accepted in ${state.stage.tag}`);
      return ok({
        state: { ...state, stage: accepted.value.state },
        calls: [],
      });
    }

    case "task_started": {
      const pending: TaskState = { tag: "pending", assignmentId: command.assignmentId };
      const ready = taskTransition(pending, { type: "deps_satisfied" });
      if (!ready.ok) return err("task rejected deps_satisfied");
      const running = taskTransition(ready.value.state, { type: "run_started", runId: command.runId });
      if (!running.ok) return err("task rejected run_started");
      return ok({
        state: {
          ...state,
          tasks: { ...state.tasks, [command.assignmentId]: running.value.state },
        },
        calls: [
          {
            kind: "child",
            contract: "session.RunWorkflow.v1",
            target: command.runId,
            payload: { assignmentId: command.assignmentId, runId: command.runId },
          },
        ],
      });
    }

    case "run_failed_failover": {
      const current = state.tasks[command.assignmentId];
      if (current === undefined) return err(`unknown task ${command.assignmentId}`);
      const waiting = taskTransition(current, { type: "binding_exhausted" });
      if (!waiting.ok) return err(`task rejected binding_exhausted in ${current.tag}`);
      const ready = taskTransition(waiting.value.state, { type: "failover_decided" });
      if (!ready.ok) return err(`task rejected failover_decided in ${waiting.value.state.tag}`);
      const restarted = taskTransition(ready.value.state, { type: "run_started", runId: command.successorRunId });
      if (!restarted.ok) return err("task rejected successor run_started");
      return ok({
        state: {
          ...state,
          tasks: { ...state.tasks, [command.assignmentId]: restarted.value.state },
        },
        calls: [
          {
            kind: "signal",
            contract: "session.runFenced.v1",
            target: command.failedRunId,
            payload: { failedRunId: command.failedRunId, successorRunId: command.successorRunId },
          },
          {
            kind: "child",
            contract: "session.RunWorkflow.v1",
            target: command.successorRunId,
            payload: {
              assignmentId: command.assignmentId,
              runId: command.successorRunId,
              predecessorRunId: command.failedRunId,
            },
          },
        ],
      });
    }

    case "lease_requested": {
      const current = state.tasks[command.assignmentId];
      if (current === undefined) return err(`unknown task ${command.assignmentId}`);
      const waiting = taskTransition(current, { type: "lease_queued", resourceRef: command.resourceRef });
      if (!waiting.ok) return err(`task rejected lease_queued in ${current.tag}`);
      return ok({
        state: { ...state, tasks: { ...state.tasks, [command.assignmentId]: waiting.value.state } },
        calls: [
          {
            kind: "activity",
            contract: "lease.acquire.v1",
            payload: { assignmentId: command.assignmentId, resourceRef: command.resourceRef },
          },
        ],
      });
    }

    case "lease_granted": {
      const current = state.tasks[command.assignmentId];
      if (current === undefined) return err(`unknown task ${command.assignmentId}`);
      const ready = taskTransition(current, { type: "lease_granted" });
      if (!ready.ok) return err(`task rejected lease_granted in ${current.tag}`);
      if (ready.value.state.tag !== "ready" || ready.value.state.runId === null) {
        return err("expected ready task with runId after lease_granted");
      }
      const running = taskTransition(ready.value.state, { type: "run_started", runId: ready.value.state.runId });
      if (!running.ok) return err("task rejected run_started after lease_granted");
      return ok({
        state: { ...state, tasks: { ...state.tasks, [command.assignmentId]: running.value.state } },
        calls: [],
      });
    }

    case "check_in_due":
      return ok({
        state,
        calls: [
          {
            kind: "activity",
            contract: "checkIn.assess.v1",
            payload: { assignmentId: command.assignmentId },
          },
        ],
      });

    case "task_completed": {
      const current = state.tasks[command.assignmentId];
      if (current === undefined) return err(`unknown task ${command.assignmentId}`);
      const done = taskTransition(current, { type: "result_accepted", resultRef: command.resultRef });
      if (!done.ok) return err(`task rejected result_accepted in ${current.tag}`);
      return ok({
        state: { ...state, tasks: { ...state.tasks, [command.assignmentId]: done.value.state } },
        calls: [],
      });
    }

    case "stage_tasks_done": {
      if (state.stage === null) return err("no active stage");
      const gating = stageTransition(state.stage, { type: "all_tasks_done" });
      if (!gating.ok) return err(`stage rejected all_tasks_done in ${state.stage.tag}`);
      return ok({
        state: { ...state, stage: gating.value.state },
        calls: [
          {
            kind: "activity",
            contract: "gate.assess.v1",
            payload: { itemId: state.item.itemId, traversal: state.stage.traversal },
          },
        ],
      });
    }

    case "human_decision_requested":
      return ok({
        state,
        calls: [
          {
            kind: "child",
            contract: "humanDesk.HumanStepWorkflow.v1",
            target: command.stepId,
            payload: { stepId: command.stepId, itemId: state.item.itemId },
          },
          {
            kind: "activity",
            contract: "approval.request.v1",
            payload: { approvalRef: command.approvalRef, itemId: state.item.itemId },
          },
        ],
      });

    case "human_step_cancelled":
      return ok({
        state,
        calls: [
          {
            kind: "cancel",
            contract: "humanDesk.HumanStepWorkflow.v1",
            target: command.stepId,
            payload: { stepId: command.stepId },
          },
        ],
      });

    case "gate_resolved": {
      if (state.stage === null) return err("no active stage");
      const exited = stageTransition(state.stage, { type: "all_gates_resolved", findings: command.findings });
      if (!exited.ok) return err(`stage rejected all_gates_resolved in ${state.stage.tag}`);
      return ok({
        state: { ...state, stage: exited.value.state },
        calls: [],
      });
    }

    case "record_adr":
      return ok({
        state,
        calls: [
          {
            kind: "activity",
            contract: "knowledge.recordAdr.v1",
            payload: { outcomeRef: command.outcomeRef },
          },
        ],
      });

    case "plan_publication":
      return ok({
        state,
        calls: [
          {
            kind: "activity",
            contract: "publication.plan.v1",
            payload: { reviewedPlanRef: command.reviewedPlanRef },
          },
        ],
      });

    case "read_back_publication":
      return ok({
        state,
        calls: [
          {
            kind: "activity",
            contract: "publication.readBack.v1",
            payload: { publicationRef: command.publicationRef },
          },
        ],
      });

    case "admit_linked":
      return ok({
        state,
        calls: [
          {
            kind: "activity",
            contract: "intake.admitLinked.v1",
            payload: { linkedRef: command.linkedRef },
          },
        ],
      });

    case "redirect_message":
      return ok({
        state,
        calls: [
          {
            kind: "activity",
            contract: "messaging.redirect.v1",
            payload: { assignmentId: command.assignmentId },
          },
        ],
      });

    case "check_divergence":
      return ok({
        state,
        calls: [
          {
            kind: "activity",
            contract: "recovery.checkDivergence.v1",
            payload: { itemId: state.item.itemId },
          },
        ],
      });

    case "migration_checked": {
      const checkCall: CommandLogEntry = {
        kind: "activity",
        contract: "releases.checkMigration.v1",
        payload: { fromDigest: state.manifestDigest, toDigest: command.targetDigest },
      };
      if (command.compatible) {
        return ok({ state: { ...state, manifestDigest: command.targetDigest }, calls: [checkCall] });
      }
      const parked = itemTransition(state.item, { type: "migration_required" });
      if (!parked.ok) return err(`item rejected migration_required in ${state.item.tag}`);
      return ok({ state: { ...state, item: parked.value.state }, calls: [checkCall] });
    }

    case "migration_completed": {
      const resumed = itemTransition(state.item, { type: "migration_completed" });
      if (!resumed.ok) return err(`item rejected migration_completed in ${state.item.tag}`);
      return ok({
        state: { ...state, item: resumed.value.state, manifestDigest: command.newManifestDigest },
        calls: [],
      });
    }

    case "start_operation": {
      const planned = planOperation(
        { operationKey: command.operationKey, steps: command.steps },
        state.activeOperation,
      );
      const started = operationTransition(planned.operation, { type: "dispatch_started" });
      if (!started.ok) return err(`operation rejected dispatch_started in ${planned.operation.tag}`);
      return ok({
        state: {
          ...state,
          activeOperation: { ...planned, operation: started.value.state },
        },
        calls: [
          {
            kind: "activity",
            contract: "effect.propose.v1",
            payload: { operationKey: command.operationKey, stepCount: command.steps.length },
          },
        ],
      });
    }

    case "owner_command": {
      if (command.action === "pause") {
        const paused = itemTransition(state.item, { type: "human_pause" });
        if (!paused.ok) return err(`item rejected human_pause in ${state.item.tag}`);
        return ok({ state: { ...state, item: paused.value.state }, calls: [] });
      }
      if (command.action === "resume") {
        const resumed = itemTransition(state.item, { type: "human_resume" });
        if (!resumed.ok) return err(`item rejected human_resume in ${state.item.tag}`);
        return ok({ state: { ...state, item: resumed.value.state }, calls: [] });
      }
      const cancelled = itemTransition(state.item, {
        type: "human_cancel",
        openTasks: command.openTasks ?? [],
      });
      if (!cancelled.ok) return err(`item rejected human_cancel in ${state.item.tag}`);
      return ok({ state: { ...state, item: cancelled.value.state }, calls: [] });
    }

    case "item_complete": {
      const done = itemTransition(state.item, {
        type: "pipeline_completed",
        committedOutputs: command.committedOutputs,
        dispositions: [],
      });
      if (!done.ok) return err(`item rejected pipeline_completed in ${state.item.tag}`);
      return ok({ state: { ...state, item: done.value.state }, calls: [] });
    }
  }
}

export interface StepExecutionOutcome {
  readonly dispatchOutcome:
    | { readonly kind: "succeeded"; readonly externalRef: string }
    | { readonly kind: "ambiguous"; readonly reason: string };
  readonly probeOutcome: ProbeResult;
  readonly authoritativeAfterMs: number;
  readonly elapsedMs: number;
}

export interface OperationStepResult {
  readonly plan: OperationPlan;
  readonly calls: readonly CommandLogEntry[];
}

/**
 * Advances the next actionable step of an OperationPlan using domain-effects reducers:
 * dispatches, handles ambiguous worker crashes via probe + classifyProbe + reconcile,
 * and transitions the parent operation to complete or needs_owner when appropriate.
 */
export function runOperationStep(plan: OperationPlan, outcome: StepExecutionOutcome): OperationStepResult {
  const decision = nextStep(plan);
  if (decision.kind === "done" || decision.kind === "blocked") {
    return { plan, calls: [] };
  }

  const calls: CommandLogEntry[] = [];
  let stepState = decision.step.state;

  if (decision.kind === "dispatch") {
    if (stepState.tag === "proposed") {
      const auth = stepTransition(stepState, { type: "final_check_allowed" });
      if (auth.ok) stepState = auth.value.state;
    }
    if (stepState.tag === "authorized") {
      const disp = stepTransition(stepState, { type: "dispatch_started" });
      if (disp.ok) stepState = disp.value.state;
    }
    calls.push({
      kind: "activity",
      contract: "effect.dispatch.v1",
      payload: { operationKey: plan.operationKey, stepKey: decision.step.stepKey },
    });

    if (outcome.dispatchOutcome.kind === "succeeded") {
      const obs = stepTransition(stepState, {
        type: "call_succeeded",
        externalRef: outcome.dispatchOutcome.externalRef,
      });
      if (obs.ok) stepState = obs.value.state;
    } else {
      const unc = stepTransition(stepState, {
        type: "call_ambiguous",
        reason: outcome.dispatchOutcome.reason,
      });
      if (unc.ok) stepState = unc.value.state;
    }
  }

  // Probe and reconcile observed or uncertain steps.
  if (stepState.tag === "uncertain") {
    const rec = stepTransition(stepState, { type: "reconcile_started" });
    if (rec.ok) stepState = rec.value.state;
  }

  if (stepState.tag === "observed" || stepState.tag === "reconciling") {
    calls.push({
      kind: "activity",
      contract: "effect.probe.v1",
      payload: { operationKey: plan.operationKey, stepKey: decision.step.stepKey },
    });
    const probeEvent = classifyProbe(outcome.probeOutcome, outcome.authoritativeAfterMs, outcome.elapsedMs);
    if (stepState.tag === "reconciling") {
      calls.push({
        kind: "activity",
        contract: "effect.reconcile.v1",
        payload: { operationKey: plan.operationKey, stepKey: decision.step.stepKey, event: probeEvent.type },
      });
    }
    const probed = stepTransition(stepState, probeEvent);
    if (probed.ok) stepState = probed.value.state;
  }

  const updatedSteps = plan.steps.map((s) => (s.stepKey === decision.step.stepKey ? { ...s, state: stepState } : s));
  let updatedPlan: OperationPlan = { ...plan, steps: updatedSteps };

  const after = nextStep(updatedPlan);
  if (after.kind === "done" && updatedPlan.operation.tag === "in_progress") {
    const completed = operationTransition(updatedPlan.operation, { type: "all_steps_verified" });
    if (completed.ok) updatedPlan = { ...updatedPlan, operation: completed.value.state };
  } else if (after.kind === "blocked" && updatedPlan.operation.tag === "in_progress") {
    const escalated = operationTransition(updatedPlan.operation, {
      type: "step_needs_owner",
      reason: after.reason,
    });
    if (escalated.ok) updatedPlan = { ...updatedPlan, operation: escalated.value.state };
  }

  return { plan: updatedPlan, calls };
}
