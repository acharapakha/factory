// WorkItemWorkflow: interprets domain-work and domain-effects machines through declared Temporal
// contracts only. Deterministic, pinned-versioning-safe, and content-free.

import type {
  AdmissionAssessment,
  ApprovalRef,
  AssessmentInput,
  BoundIntakeSignal,
  Causation,
  GateVerdict,
  HumanStepClosedSignal,
  HumanStepRef,
  HumanStepRefusal,
  HumanStepRequestedSignal,
  Id,
  ItemManifest,
  LeaseDeniedSignal,
  LeaseGrantedSignal,
  LinkedOutcome,
  OwnerCommand,
  OwnerCommandDisposition,
  PipelineApprovalResolved,
  ProbeFailure,
  ProbeResult,
  ProposalReceipt,
  ReleaseRevoked,
  RunOutcome,
  RunStart,
  RuntimeResolution,
  SettingsSnapshotActivatedEvent,
  StepDisposition,
  TransitionRecordRequest,
} from "@acharapakha/factory-contracts";
import {
  applyStepEvent,
  classifyProbe,
  type EffectIntent,
  nextStep,
  type OperationPlan,
  planOperation,
  reconcileBackoffMs,
} from "@acharapakha/factory-domain-effects";
import {
  type EdgeCounters,
  type EdgeExtension,
  type IntakeState,
  type ItemEvent,
  type ItemState,
  intakeTransition,
  itemTransition,
  resolveRoutingOutcome,
  route,
  type StageEvent,
  type StageState,
  stageTransition,
  type TaskEvent,
  type TaskState,
  taskTransition,
  type ValidWorkType,
  validateWorkType,
  type WorkEffect,
} from "@acharapakha/factory-domain-work";
import type { AssignmentId, ItemId, Instant as KernelInstant, ProjectId, RunId } from "@acharapakha/factory-kernel";
import {
  type ActivityOptions,
  ApplicationFailure,
  allHandlersFinished,
  condition,
  defineQuery,
  ParentClosePolicy,
  setHandler,
  sleep,
  workflowInfo,
} from "@temporalio/workflow";
import {
  callActivity,
  cancelExternal,
  continueAsNew,
  receiveSignal,
  receiveUpdate,
  type StartedChild,
  signalExternal,
  startChild,
} from "./generated/calls.ts";
import {
  type CheckInQueueItem,
  type StageExecutionPlan,
  type StageTaskPlan,
  WORK_ITEM_CURSOR_QUERY,
  WORK_ITEM_STATE_QUERY,
  type WorkflowCursor,
  type WorkflowDeadline,
  type WorkItemContinuationState,
  type WorkItemSnapshot,
  type WorkItemWorkflowInput,
  type WorkItemWorkflowResult,
} from "./types.ts";

const DEFAULT_HISTORY_SOFT_LIMIT = 10_000;
const DEFAULT_OBSERVE_WINDOW_MS = 1_000;

const RECORD_TRANSITION_OPTIONS: ActivityOptions = {
  startToCloseTimeout: "30s",
  retry: {
    initialInterval: "1s",
    maximumInterval: "1m",
    nonRetryableErrorTypes: ["attempt_superseded", "IDEMPOTENCY_CONFLICT", "invalid_transition"],
  },
};

const CONTROL_ACTIVITY_OPTIONS: ActivityOptions = {
  startToCloseTimeout: "1m",
};

const DISPATCH_ACTIVITY_OPTIONS: ActivityOptions = {
  startToCloseTimeout: "1m",
  retry: { maximumAttempts: 1 },
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function nowInstant(): KernelInstant {
  return Date.now() as KernelInstant;
}

function makeRunId(value: string): RunId {
  return value as RunId;
}

function expectVariant<T extends { readonly variant: string }>(
  value: unknown,
  expected: readonly string[],
  label: string,
): T {
  if (!isRecord(value) || typeof value.variant !== "string" || !expected.includes(value.variant)) {
    throw ApplicationFailure.nonRetryable(`unexpected ${label} response`, "contract_violation");
  }
  return value as T;
}

function expectObject<T>(value: unknown, field: string, label: string): T {
  if (!isRecord(value) || !(field in value)) {
    throw ApplicationFailure.nonRetryable(`unexpected ${label} response`, "contract_violation");
  }
  return value as T;
}

function isHumanStepRefusal(value: unknown): value is HumanStepRefusal {
  return isRecord(value) && value.refused === true && typeof value.reason === "string";
}

function isTerminalItem(state: ItemState): boolean {
  return state.tag === "delivered" || state.tag === "failed" || state.tag === "closed" || state.tag === "cancelled";
}

function isTerminalTask(state: TaskState): boolean {
  return state.tag === "done" || state.tag === "failed" || state.tag === "cancelled";
}

function isOwnerCommand(value: unknown): value is OwnerCommand {
  return (
    isRecord(value) &&
    typeof value.variant === "string" &&
    typeof value.commandKey === "string" &&
    typeof value.itemId === "string"
  );
}

function validateOwnerCommandState(itemState: ItemState, cmd: OwnerCommand, expectedItemId: ItemId): string | null {
  if (cmd.commandKey.length === 0) return "commandKey must be non-empty";
  if (cmd.itemId !== expectedItemId) return `itemId mismatch: expected ${expectedItemId}`;
  switch (cmd.variant) {
    case "pause":
      return itemState.tag === "running" ? null : `item is ${itemState.tag}; cannot pause`;
    case "resume":
      return itemState.tag === "paused" ? null : `item is ${itemState.tag}; cannot resume`;
    case "cancel":
      return isTerminalItem(itemState) ? `item is ${itemState.tag}; cannot cancel` : null;
    case "stop":
      return itemState.tag === "running" ? null : `item is ${itemState.tag}; cannot stop`;
    case "approve":
    case "steer":
    case "extend":
    case "request_migration":
      return isTerminalItem(itemState) ? `item is ${itemState.tag}; cannot apply ${cmd.variant}` : null;
    default:
      return "unknown owner command";
  }
}

export async function WorkItemWorkflow(input: WorkItemWorkflowInput): Promise<WorkItemWorkflowResult> {
  if (!isRecord(input) || (input.kind !== "start" && input.kind !== "continue")) {
    throw ApplicationFailure.nonRetryable("invalid workflow input", "invalid_request");
  }

  const rawDefinition = input.kind === "start" ? input.workDefinition : input.state.workDefinition;
  const validated = validateWorkType(rawDefinition);
  if (!validated.ok) {
    throw ApplicationFailure.nonRetryable(
      `invalid_work_definition: ${validated.error.map((e) => e.error).join("; ")}`,
      "invalid_work_definition",
    );
  }
  const def: ValidWorkType = validated.value;

  const projectId: ProjectId = input.kind === "start" ? input.projectId : input.state.projectId;
  const itemId: ItemId = input.kind === "start" ? input.itemId : input.state.itemId;
  const correlationId: Id = input.kind === "start" ? input.correlationId : input.state.correlationId;
  const stagePlans: Readonly<Record<string, StageExecutionPlan>> =
    input.kind === "start" ? input.stagePlans : input.state.stagePlans;
  const observeWindowMs =
    input.kind === "start" ? (input.observeWindowMs ?? DEFAULT_OBSERVE_WINDOW_MS) : input.state.observeWindowMs;
  const historySoftLimit =
    input.kind === "start" ? (input.historySoftLimit ?? DEFAULT_HISTORY_SOFT_LIMIT) : input.state.historySoftLimit;
  const continueAsNewCount = input.kind === "start" ? 0 : input.state.continueAsNewCount;

  // Mutable workflow state boxed in one object so helper functions and signal handlers share
  // cleanly typed state transitions without losing narrowing across closures.
  const wf: {
    intake: IntakeState | null;
    item: ItemState;
    stage: StageState | null;
  } = {
    intake:
      input.kind === "continue"
        ? input.state.intakeState
        : input.intake !== undefined
          ? { tag: "observed", record: input.intake.record }
          : null,
    item: input.kind === "continue" ? input.state.itemState : { tag: "received", itemId, waiters: input.waiters ?? [] },
    stage: null,
  };

  const workTypeRef = {
    id: def.definition.typeId,
    requiredOutputs: def.definition.requiredOutputs.map((o) => o.outputId),
  };

  let itemManifestRef: Id = input.kind === "continue" ? input.state.itemManifestRef : "man_default";
  let pinnedRuntimeRef: Id | null = input.kind === "continue" ? input.state.pinnedRuntimeRef : null;
  let nextStageId: string | null = input.kind === "continue" ? input.state.nextStageId : def.definition.initialStage;
  let traversalSeq = input.kind === "continue" ? input.state.traversalSeq : 0;
  let completedTraversalsInRun = 0;
  let previousRuntimeDigest: string | null = input.kind === "continue" ? input.state.previousRuntimeDigest : null;
  let edgeCounters: EdgeCounters = input.kind === "continue" ? input.state.edgeCounters : {};
  let extensions: EdgeExtension[] = input.kind === "continue" ? [...input.state.extensions] : [];
  let effectSeq = input.kind === "continue" ? input.state.effectSeq : 0;
  const awaitingEvidenceIds: Id[] = input.kind === "continue" ? [...input.state.awaitingEvidenceIds] : [];
  const openHumanSteps = new Set<Id>(input.kind === "continue" ? input.state.openHumanSteps : []);
  const committedOutputs: string[] = input.kind === "continue" ? [...input.state.committedOutputs] : [];
  const appliedCommands = new Map<string, OwnerCommandDisposition>(
    input.kind === "continue" ? input.state.appliedCommands.map((c) => [c.commandKey, c.disposition]) : [],
  );
  const checkInQueue: CheckInQueueItem[] = input.kind === "continue" ? [...input.state.checkInQueue] : [];
  const seenCheckInKeys = new Set<string>(input.kind === "continue" ? input.state.seenCheckInKeys : []);
  const deadlines: WorkflowDeadline[] = input.kind === "continue" ? [...input.state.deadlines] : [];
  let lastRefusal: HumanStepRefusal | null = input.kind === "continue" ? input.state.lastRefusal : null;

  // Active traversal runtime tracking (cleared at stage boundaries before continue-as-new).
  const tasks = new Map<AssignmentId, TaskState>();
  const activeRunChildren = new Map<RunId, StartedChild>();
  const assignmentToRun = new Map<AssignmentId, RunId>();
  const activeHumanStepAssignments = new Map<Id, AssignmentId>();
  let heldTurnSlots = 0;
  let dispatchStarted = false;
  let revocationDeferred = false;
  const deferredRevocations: ReleaseRevoked[] = [];
  let activeApprovalId: Id | null = null;

  // Boxed refs so TypeScript control-flow narrowing does not collapse signal-mutated variables to `never`.
  const signals: {
    intake: BoundIntakeSignal | null;
    approval: PipelineApprovalResolved | null;
    revocation: ReleaseRevoked | null;
    migration: { readonly targetManifestRef: Id; readonly planRef: Id } | null;
  } = {
    intake: null,
    approval: null,
    revocation: null,
    migration: null,
  };

  const currentItem = (): ItemState => wf.item;
  const currentStage = (): StageState | null => wf.stage;
  const currentApproval = (): PipelineApprovalResolved | null => signals.approval;

  const causation = (): Causation => ({ variant: "root", correlationId });

  async function recordTransition(fromState: string, toState: string): Promise<void> {
    effectSeq += 1;
    const req: TransitionRecordRequest = {
      projectId,
      itemId,
      fromState,
      toState,
      causation: causation(),
    };
    await callActivity("pipeline.recordTransition.v1", RECORD_TRANSITION_OPTIONS, req);
  }

  function applyItemEvent(event: ItemEvent): readonly WorkEffect[] {
    const prev = wf.item.tag;
    const res = itemTransition(wf.item, event);
    if (!res.ok) return [];
    wf.item = res.value.state;
    if (prev !== wf.item.tag) {
      effectSeq += 1;
    }
    return res.value.effects;
  }

  function applyTaskEvent(assignmentId: AssignmentId, event: TaskEvent): readonly WorkEffect[] {
    const current = tasks.get(assignmentId);
    if (current === undefined) return [];
    const res = taskTransition(current, event);
    if (!res.ok) return [];
    tasks.set(assignmentId, res.value.state);
    return res.value.effects;
  }

  async function executeWorkEffects(effects: readonly WorkEffect[]): Promise<void> {
    for (const effect of effects) {
      switch (effect.kind) {
        case "record_fact": {
          await recordTransition("fact", effect.fact.fact);
          break;
        }
        case "assess_checkin": {
          effectSeq += 1;
          const assessmentInput: AssessmentInput = {
            projectId,
            itemId,
            triggerId: `chk_${effectSeq}`,
            trigger: effect.reason,
          };
          const rawOutcome = await callActivity("checkIn.assess.v1", CONTROL_ACTIVITY_OPTIONS, assessmentInput);
          if (rawOutcome === "stop") {
            applyItemEvent({ type: "checkin_stop" });
          }
          break;
        }
        case "release_turn_slot": {
          if (heldTurnSlots > 0) heldTurnSlots -= 1;
          break;
        }
        case "release_run_leases": {
          effectSeq += 1;
          const runId = assignmentToRun.get(effect.assignmentId);
          await callActivity("lease.release.v1", CONTROL_ACTIVITY_OPTIONS, {
            assignmentId: effect.assignmentId,
            ...(runId !== undefined ? { runId } : {}),
            reason: "run_enters_wait",
            stageDeclaresHold: false,
          });
          break;
        }
        case "hold_leases_for_verification": {
          effectSeq += 1;
          await callActivity("lease.release.v1", CONTROL_ACTIVITY_OPTIONS, {
            assignmentId: effect.assignmentId,
            runId: effect.runId,
            verificationRef: effect.stepId,
            reason: "run_enters_wait",
            stageDeclaresHold: true,
          });
          break;
        }
        case "release_verification_leases": {
          effectSeq += 1;
          await callActivity("lease.release.v1", CONTROL_ACTIVITY_OPTIONS, {
            assignmentId: effect.assignmentId,
            verificationRef: effect.stepId,
            reason: effect.reason,
            stageDeclaresHold: false,
          });
          break;
        }
        case "fence_traversal_runs": {
          for (const [runId] of activeRunChildren) {
            effectSeq += 1;
            try {
              await signalExternal("session.runFenced.v1", `run/${runId}`, {
                reason: "release_revoked",
                causeRef: effect.traversal.stageId,
              });
            } catch {
              // Child run may already be closed.
            }
          }
          break;
        }
        case "cancel_task": {
          const taskEffects = applyTaskEvent(effect.assignmentId, { type: "task_cancelled" });
          await executeWorkEffects(taskEffects);
          break;
        }
        case "cancel_run": {
          effectSeq += 1;
          const runWfId = `run/${effect.runId}`;
          try {
            await signalExternal("session.runCancelled.v1", runWfId, { reason: "item_cancelled" });
          } catch {
            try {
              await cancelExternal("session.RunWorkflow.v1", runWfId);
            } catch {
              // Child run is already closed.
            }
          }
          activeRunChildren.delete(effect.runId);
          if (heldTurnSlots > 0) heldTurnSlots -= 1;
          break;
        }
        case "cancel_human_step": {
          effectSeq += 1;
          const hsWfId = `hs/${effect.stepId}`;
          const assignmentId = activeHumanStepAssignments.get(effect.stepId);
          if (assignmentId !== undefined) {
            try {
              await signalExternal("humanDesk.stepWithdrawn.v1", hsWfId, {
                stepId: effect.stepId,
                assignmentId,
              });
            } catch {
              try {
                await cancelExternal("humanDesk.HumanStepWorkflow.v1", hsWfId);
              } catch {
                // Human step is already closed.
              }
            }
          } else {
            try {
              await cancelExternal("humanDesk.HumanStepWorkflow.v1", hsWfId);
            } catch {
              // Human step is already closed.
            }
          }
          openHumanSteps.delete(effect.stepId);
          activeHumanStepAssignments.delete(effect.stepId);
          break;
        }
        case "item_event": {
          if (effect.event === "runtime_unavailable") {
            const itemEffects = applyItemEvent({ type: "runtime_unavailable" });
            await executeWorkEffects(itemEffects);
          }
          break;
        }
        case "void_approvals": {
          activeApprovalId = null;
          await recordTransition("approvals", "voided");
          break;
        }
        case "start_observe_window": {
          deadlines.push({ kind: "observe_window", atMs: Date.now() + observeWindowMs });
          break;
        }
        case "select_admission":
        case "select_stage_runtime":
        case "create_assignments":
        case "request_gates":
        case "admit_linked":
        case "signal_waiter":
          break;
      }
    }
  }

  async function openHumanStepForAssignment(
    stepId: Id,
    assignmentId: AssignmentId,
    verificationHold: boolean,
  ): Promise<void> {
    if (openHumanSteps.has(stepId)) return;
    openHumanSteps.add(stepId);
    activeHumanStepAssignments.set(stepId, assignmentId);
    const taskEffects = applyTaskEvent(assignmentId, {
      type: "human_step_opened",
      stepId,
      verificationHold,
    });
    await executeWorkEffects(taskEffects);
    effectSeq += 1;
    await startChild("humanDesk.HumanStepWorkflow.v1", {
      workflowId: `hs/${stepId}`,
      parentClosePolicy: ParentClosePolicy.ABANDON,
      args: [{ stepId, scope: { projectId, itemId, assignmentId } }],
    });
  }

  // Register read-only queries (inline defineQuery required by boundary rule C5).
  setHandler(
    defineQuery<WorkflowCursor>(WORK_ITEM_CURSOR_QUERY),
    (): WorkflowCursor => ({
      effectSeq,
      awaitingEvidenceIds: [...awaitingEvidenceIds],
    }),
  );

  setHandler(
    defineQuery<WorkItemSnapshot>(WORK_ITEM_STATE_QUERY),
    (): WorkItemSnapshot => ({
      itemState: wf.item,
      intakeState: wf.intake,
      stageState: wf.stage,
      tasks: [...tasks.values()],
      heldTurnSlots,
      effectSeq,
      awaitingEvidenceIds: [...awaitingEvidenceIds],
      openHumanSteps: [...openHumanSteps],
      edgeCounters,
      extensions: [...extensions],
      checkInQueue: [...checkInQueue],
      revocationDeferred,
      lastRefusal,
      continueAsNewCount,
    }),
  );

  // Register signal handlers (inline receiveSignal required by boundary rule C5).
  setHandler(receiveSignal("pipeline.intakeReceived.v1"), (...args: unknown[]) => {
    signals.intake = expectObject<BoundIntakeSignal>(args[0], "intakeId", "pipeline.intakeReceived.v1");
  });

  setHandler(receiveSignal("pipeline.approvalResolved.v1"), (...args: unknown[]) => {
    const resolved = expectObject<PipelineApprovalResolved>(args[0], "approvalId", "pipeline.approvalResolved.v1");
    if (activeApprovalId === null || resolved.approvalId === activeApprovalId) {
      signals.approval = resolved;
    }
  });

  setHandler(receiveSignal("pipeline.humanStepRequested.v1"), async (...args: unknown[]) => {
    const req = expectObject<HumanStepRequestedSignal>(args[0], "stepId", "pipeline.humanStepRequested.v1");
    await openHumanStepForAssignment(req.stepId, req.assignmentId, false);
  });

  setHandler(receiveSignal("pipeline.humanStepClosed.v1"), async (...args: unknown[]) => {
    const closed = expectObject<HumanStepClosedSignal>(args[0], "assignmentId", "pipeline.humanStepClosed.v1");
    openHumanSteps.delete(closed.outcome.stepId);
    activeHumanStepAssignments.delete(closed.outcome.stepId);
    const eventType = closed.outcome.variant === "done" ? "human_step_done" : "human_step_cancelled";
    const taskEffects = applyTaskEvent(closed.assignmentId, { type: eventType });
    await executeWorkEffects(taskEffects);
  });

  setHandler(receiveSignal("pipeline.leaseGranted.v1"), async (...args: unknown[]) => {
    const granted = expectObject<LeaseGrantedSignal>(args[0], "assignmentId", "pipeline.leaseGranted.v1");
    const taskEffects = applyTaskEvent(granted.assignmentId, { type: "lease_granted" });
    await executeWorkEffects(taskEffects);
  });

  setHandler(receiveSignal("pipeline.leaseDenied.v1"), async (...args: unknown[]) => {
    const denied = expectObject<LeaseDeniedSignal>(args[0], "assignmentId", "pipeline.leaseDenied.v1");
    const taskEffects = applyTaskEvent(denied.assignmentId, {
      type: "lease_denied",
      reasonCode: denied.reasonCode,
    });
    await executeWorkEffects(taskEffects);
  });

  setHandler(receiveSignal("pipeline.linkedOutcome.v1"), async (...args: unknown[]) => {
    const outcome = expectObject<LinkedOutcome>(args[0], "sourceItemId", "pipeline.linkedOutcome.v1");
    for (const [assignmentId, task] of tasks) {
      if (task.tag === "waiting_linked_item" && task.linkedItemId === outcome.sourceItemId) {
        const entry = outcome.waitingItems.find((w) => w.itemId === itemId);
        if (entry?.disposition.variant === "resume") {
          const fx = applyTaskEvent(assignmentId, {
            type: "linked_resumed",
            criteriaRef: entry.disposition.criteriaRef,
            inputRefs: entry.disposition.inputRefs,
          });
          await executeWorkEffects(fx);
        } else if (entry?.disposition.variant === "superseded_by") {
          const fx = applyTaskEvent(assignmentId, {
            type: "linked_superseded",
            by: entry.disposition.itemIds,
          });
          await executeWorkEffects(fx);
        } else {
          const fx = applyTaskEvent(assignmentId, { type: "linked_ended_unresolved" });
          await executeWorkEffects(fx);
        }
      }
    }
  });

  setHandler(receiveSignal("pipeline.runtimeRevoked.v1"), (...args: unknown[]) => {
    const revoked = expectObject<ReleaseRevoked>(args[0], "componentDigest", "pipeline.runtimeRevoked.v1");
    if (dispatchStarted) {
      revocationDeferred = true;
      deferredRevocations.push(revoked);
    } else {
      signals.revocation = revoked;
    }
  });

  setHandler(receiveSignal("pipeline.snapshotActivated.v1"), (...args: unknown[]) => {
    const activated = expectObject<SettingsSnapshotActivatedEvent>(args[0], "eventId", "pipeline.snapshotActivated.v1");
    const key = `snap:${activated.eventId}`;
    if (!seenCheckInKeys.has(key)) {
      seenCheckInKeys.add(key);
    }
  });

  // Register Update handler with fail-closed state validator (inline receiveUpdate required by C5).
  setHandler(
    receiveUpdate("pipeline.ownerCommand.v1"),
    async (...args: unknown[]): Promise<OwnerCommandDisposition> => {
      const raw = args[0];
      if (!isOwnerCommand(raw)) {
        throw ApplicationFailure.nonRetryable("malformed owner command", "invalid_request");
      }
      const cached = appliedCommands.get(raw.commandKey);
      if (cached !== undefined) return cached;

      const reason = validateOwnerCommandState(wf.item, raw, itemId);
      if (reason !== null) {
        const declined: OwnerCommandDisposition = {
          variant: "declined",
          decline: { code: "invalid_request", recovery: { variant: "none" } },
        };
        appliedCommands.set(raw.commandKey, declined);
        return declined;
      }

      switch (raw.variant) {
        case "pause": {
          const fx = applyItemEvent({ type: "human_pause" });
          await executeWorkEffects(fx);
          await recordTransition("running", "paused");
          break;
        }
        case "resume": {
          const fx = applyItemEvent({ type: "human_resume" });
          await executeWorkEffects(fx);
          await recordTransition("paused", "running");
          break;
        }
        case "cancel": {
          const openTaskIds = [...tasks.entries()].filter(([, t]) => !isTerminalTask(t)).map(([id]) => id);
          const fx = applyItemEvent({ type: "human_cancel", openTasks: openTaskIds });
          await executeWorkEffects(fx);
          for (const stepId of [...openHumanSteps]) {
            effectSeq += 1;
            await cancelExternal("humanDesk.HumanStepWorkflow.v1", `hs/${stepId}`);
            openHumanSteps.delete(stepId);
          }
          await recordTransition("open", "cancelled");
          break;
        }
        case "stop": {
          for (const [runId] of activeRunChildren) {
            effectSeq += 1;
            await signalExternal("session.stopAuthorized.v1", `run/${runId}`, {
              reason: "owner_stop",
              ...(raw.reasonRef !== undefined ? { causeRef: raw.reasonRef } : {}),
            });
          }
          const fx = applyItemEvent({ type: "human_pause" });
          await executeWorkEffects(fx);
          await recordTransition("running", "paused");
          break;
        }
        case "extend": {
          effectSeq += 1;
          await callActivity("settings.recordItemExtension.v1", CONTROL_ACTIVITY_OPTIONS, {
            requestId: `ext_${effectSeq}`,
            projectId,
            itemId,
            extensionKey: raw.extensionKind,
            valueRef: `val_${raw.amount}`,
            citationRef: raw.commandKey,
          });
          extensions = [
            ...extensions,
            { edgeId: raw.extensionKind, extraTraversals: raw.amount, citationRef: raw.commandKey },
          ];
          break;
        }
        case "request_migration": {
          signals.migration = {
            targetManifestRef: raw.targetManifestRef,
            planRef: raw.planRef,
          };
          break;
        }
        case "approve": {
          signals.approval = {
            approvalId: raw.approvalId,
            scopeDigest: "sha256:0000000000000000000000000000000000000000000000000000000000000000",
            state: "approved",
          };
          break;
        }
        case "steer": {
          effectSeq += 1;
          await callActivity("messaging.redirect.v1", CONTROL_ACTIVITY_OPTIONS, {
            projectId,
            itemId,
            messageId: raw.messageId,
          });
          break;
        }
      }

      const applied: OwnerCommandDisposition = {
        variant: "applied",
        operationRef: `op_${raw.commandKey}`,
      };
      appliedCommands.set(raw.commandKey, applied);
      return applied;
    },
    {
      validator(...args: unknown[]): void {
        const raw = args[0];
        if (!isOwnerCommand(raw)) {
          throw ApplicationFailure.nonRetryable("malformed owner command", "invalid_request");
        }
        if (appliedCommands.has(raw.commandKey)) return;
        const reason = validateOwnerCommandState(wf.item, raw, itemId);
        if (reason !== null) {
          throw ApplicationFailure.nonRetryable(reason, "invalid_request");
        }
      },
    },
  );

  // --- Phase 1: Intake & Admission (only on fresh start when intake is configured) ---
  if (input.kind === "start" && input.intake !== undefined && wf.intake !== null) {
    if (input.intake.awaitSignal === true) {
      await condition(() => signals.intake !== null || wf.item.tag === "cancelled");
      if (wf.item.tag === "cancelled") {
        return { itemState: wf.item, effectSeq, edgeCounters, continueAsNewCount };
      }
    }

    const intakeId = signals.intake?.intakeId ?? `intake_${itemId}`;
    const rawAssessment = await callActivity("intake.prepareAdmission.v1", CONTROL_ACTIVITY_OPTIONS, {
      projectId,
      intakeId,
    });
    const assessment = expectVariant<AdmissionAssessment>(
      rawAssessment,
      ["admit", "held", "refused_depth", "dismissed"],
      "intake.prepareAdmission.v1",
    );

    const lineageDepth = input.intake.lineageDepth ?? 0;
    const maxLineageDepth = def.definition.lineageRules.maximumDepth;
    const evalEvent = {
      type: "intake_evaluated" as const,
      sourceInTrigger: assessment.variant !== "dismissed",
      publicationBarrierOpen: assessment.variant === "held",
      openBlockers: 0,
      projectSuspended: false,
      lineageDepth: assessment.variant === "refused_depth" ? maxLineageDepth + 1 : lineageDepth,
      maxLineageDepth,
    };

    const intakeRes = intakeTransition(wf.intake, evalEvent);
    if (!intakeRes.ok) {
      throw ApplicationFailure.nonRetryable("intake evaluation rejected", "invalid_transition");
    }
    wf.intake = intakeRes.value.state;
    await executeWorkEffects(intakeRes.value.effects);

    if (wf.intake.tag === "dismissed" || wf.intake.tag === "refused_depth" || wf.intake.tag === "held") {
      return { itemState: wf.item, effectSeq, edgeCounters, continueAsNewCount };
    }

    effectSeq += 1;
    const rawManifest = await callActivity("releases.resolveItemManifest.v1", CONTROL_ACTIVITY_OPTIONS, {
      projectId,
      itemId,
      admissionId: intakeId,
      workType: def.definition.typeId,
      riskRef: "risk_default",
    });
    const manifest = expectObject<ItemManifest>(rawManifest, "manifestId", "releases.resolveItemManifest.v1");
    itemManifestRef = manifest.manifestId;
    pinnedRuntimeRef = manifest.pinnedRuntimeRef ?? null;

    const admittedRes = intakeTransition(wf.intake, {
      type: "admission_selected",
      itemId,
      itemManifestRef: manifest.manifestId,
      pinnedRuntimeRef: manifest.pinnedRuntimeRef ?? manifest.manifestId,
    });
    if (!admittedRes.ok) {
      throw ApplicationFailure.nonRetryable("admission selection rejected", "invalid_transition");
    }
    wf.intake = admittedRes.value.state;
    await executeWorkEffects(admittedRes.value.effects);
  }

  // --- Phase 2: Item Triage -> Ready -> Running (only on fresh start) ---
  if (input.kind === "start" && wf.item.tag === "received") {
    applyItemEvent({ type: "triage_started" });
    const confidence = input.triage?.confidence ?? 1;
    const confidenceThreshold = input.triage?.confidenceThreshold ?? 0.5;
    applyItemEvent({
      type: "type_proposed",
      workType: workTypeRef,
      confidence,
      confidenceThreshold,
    });
    if (currentItem().tag === "awaiting_type") {
      applyItemEvent({ type: "type_confirmed", workType: workTypeRef });
    }
    applyItemEvent({ type: "pipeline_started" });
    await recordTransition("received", wf.item.tag);
  }

  // --- Helper: Run an effect operation inside gating ---
  async function runShipEffectOperation(intent: EffectIntent, approvalId: Id): Promise<OperationPlan> {
    const planned = planOperation(intent, null);
    if (!planned.ok) {
      throw ApplicationFailure.nonRetryable(`invalid effect plan: ${planned.error.problem}`, "invalid_request");
    }
    let plan: OperationPlan = planned.value;

    while (wf.item.tag !== "cancelled") {
      const step = nextStep(plan);
      if (step === "done" || step === "blocked") break;

      // Propose step to broker for authority.
      effectSeq += 1;
      const rawProp = await callActivity("effect.propose.v1", CONTROL_ACTIVITY_OPTIONS, {
        projectId,
        itemId,
        operationKey: intent.operationKey,
        stepKey: step.stepKey,
        effectClass: intent.effectClass,
      });
      const proposal = expectObject<ProposalReceipt>(rawProp, "proposalId", "effect.propose.v1");

      if (proposal.disposition === "denied" || proposal.disposition === "rejected") {
        const deniedRes = applyStepEvent(plan, step.stepKey, { type: "authorization_denied" });
        if (deniedRes.ok) plan = deniedRes.value.plan;
        break;
      }

      const authRes = applyStepEvent(plan, step.stepKey, { type: "final_check_allowed" });
      if (!authRes.ok) break;
      plan = authRes.value.plan;

      // Dispatch with max 1 attempt (never blindly retried by Temporal).
      dispatchStarted = true;
      effectSeq += 1;
      const dispatchAt = nowInstant();
      const startRes = applyStepEvent(plan, step.stepKey, {
        type: "dispatch_started",
        at: dispatchAt,
      });
      if (startRes.ok) plan = startRes.value.plan;

      const rawDisp = await callActivity("effect.dispatch.v1", DISPATCH_ACTIVITY_OPTIONS, {
        projectId,
        itemId,
        operationKey: intent.operationKey,
        stepKey: step.stepKey,
        proposalId: proposal.proposalId,
      });
      const disp = expectObject<StepDisposition>(rawDisp, "receiptState", "effect.dispatch.v1");

      if (disp.receiptState === "verified" || disp.receiptState === "observed") {
        const obsRes = applyStepEvent(plan, step.stepKey, { type: "call_succeeded" });
        if (obsRes.ok) plan = obsRes.value.plan;
        const verRes = applyStepEvent(plan, step.stepKey, { type: "probe_present_matching" });
        if (verRes.ok) plan = verRes.value.plan;
      } else if (disp.receiptState === "uncertain" || disp.receiptState === "reconciling") {
        const uncRes = applyStepEvent(plan, step.stepKey, { type: "call_ambiguous" });
        if (uncRes.ok) plan = uncRes.value.plan;
        const recStart = applyStepEvent(plan, step.stepKey, { type: "reconcile_started" });
        if (recStart.ok) plan = recStart.value.plan;

        const rawProbe = await callActivity("effect.probe.v1", CONTROL_ACTIVITY_OPTIONS, {
          projectId,
          itemId,
          operationKey: intent.operationKey,
          stepKey: step.stepKey,
        });
        const probeResult = expectObject<ProbeResult | ProbeFailure>(rawProbe, "variant", "effect.probe.v1");
        const observedAt = nowInstant();
        const probeOutcome = classifyProbe(
          probeResult,
          { absenceAuthoritativeAfter: "never" },
          { lastDispatchAt: dispatchAt, observedAt },
        );
        if (probeOutcome === "probe_present_matching") {
          const verRes = applyStepEvent(plan, step.stepKey, { type: "probe_present_matching" });
          if (verRes.ok) plan = verRes.value.plan;
        } else if (probeOutcome === "probe_present_conflicting") {
          const confRes = applyStepEvent(plan, step.stepKey, { type: "probe_present_conflicting" });
          if (confRes.ok) plan = confRes.value.plan;
        } else {
          await sleep(reconcileBackoffMs(1));
          const recRes = applyStepEvent(plan, step.stepKey, {
            type: "probe_absent_nonauth_or_unavailable",
            at: nowInstant(),
          });
          if (recRes.ok) plan = recRes.value.plan;
        }
      } else {
        const failRes = applyStepEvent(plan, step.stepKey, { type: "call_failed_definitely" });
        if (failRes.ok) plan = failRes.value.plan;
      }

      if (plan.tag === "complete") {
        effectSeq += 1;
        await callActivity("gate.recordAccepted.v1", CONTROL_ACTIVITY_OPTIONS, {
          scope: {
            projectId,
            itemId,
            traversalId: `${itemId}:${wf.stage?.traversal.stageId ?? "ship"}:${traversalSeq}`,
          },
          operationKey: intent.operationKey,
          approvalId,
          mergeStepId: step.stepKey,
        });
      }
    }

    dispatchStarted = false;
    return plan;
  }

  // --- Phase 3: Stage Traversal Loop ---
  while (nextStageId !== null && !isTerminalItem(wf.item)) {
    if (wf.item.tag === "paused") {
      await condition(() => wf.item.tag !== "paused");
      if (isTerminalItem(wf.item)) break;
    }

    // Check stage-boundary continue-as-new (only when no child runs are open and at least one
    // traversal finished in this execution).
    if (
      activeRunChildren.size === 0 &&
      completedTraversalsInRun > 0 &&
      (workflowInfo().historyLength > historySoftLimit || workflowInfo().continueAsNewSuggested)
    ) {
      const continuation: WorkItemContinuationState = {
        projectId,
        itemId,
        correlationId,
        workDefinition: rawDefinition,
        stagePlans,
        intakeState: wf.intake,
        itemState: wf.item,
        itemManifestRef,
        pinnedRuntimeRef,
        nextStageId,
        traversalSeq,
        previousRuntimeDigest,
        edgeCounters,
        extensions,
        effectSeq,
        awaitingEvidenceIds: [...awaitingEvidenceIds],
        openHumanSteps: [...openHumanSteps],
        committedOutputs: [...committedOutputs],
        appliedCommands: [...appliedCommands.entries()].map(([commandKey, disposition]) => ({
          commandKey,
          disposition,
        })),
        checkInQueue: [...checkInQueue],
        seenCheckInKeys: [...seenCheckInKeys],
        deadlines: [...deadlines],
        lastRefusal,
        observeWindowMs,
        historySoftLimit,
        continueAsNewCount: continueAsNewCount + 1,
      };
      return continueAsNew({ kind: "continue", state: continuation });
    }

    // Handle explicit migration request at stage boundary.
    if (signals.migration !== null) {
      const migReq = signals.migration;
      signals.migration = null;
      effectSeq += 1;
      await callActivity("releases.checkMigration.v1", CONTROL_ACTIVITY_OPTIONS, {
        projectId,
        itemId,
        itemManifestRef,
        targetManifestRef: migReq.targetManifestRef,
        planRef: migReq.planRef,
      });
    }

    traversalSeq += 1;
    const currentStageId: string = nextStageId;
    const traversalId = `${itemId}:${currentStageId}:${traversalSeq}`;
    const planForStage: StageExecutionPlan = stagePlans[currentStageId] ?? { tasks: [] };

    wf.stage = {
      tag: "pending",
      traversal: { itemId, stageId: currentStageId, traversalSeq },
      fanOut: planForStage.fanOut === true,
      previousRuntimeDigest,
    };

    const advanceStage = async (ev: StageEvent): Promise<StageState | null> => {
      if (wf.stage === null) return null;
      const res = stageTransition(wf.stage, ev);
      if (!res.ok) return wf.stage;
      wf.stage = res.value.state;
      await executeWorkEffects(res.value.effects);
      return wf.stage;
    };

    await advanceStage({ type: "stage_entered" });

    // Resolve runtime (looping on revocation reselection).
    let runtimeManifestRef: Id = "rm_default";
    while (currentStage()?.tag === "resolving_runtime" && !isTerminalItem(currentItem())) {
      effectSeq += 1;
      const rawRt = await callActivity("releases.resolveRuntime.v1", CONTROL_ACTIVITY_OPTIONS, {
        projectId,
        itemId,
        traversalId,
        itemManifestRef,
        boundary: "stage",
      });
      const rt = expectVariant<RuntimeResolution>(rawRt, ["resolved", "parked"], "releases.resolveRuntime.v1");

      if (rt.variant === "parked") {
        if (rt.reason === "MIGRATION_REQUIRED") {
          applyItemEvent({ type: "migration_required" });
          await condition(() => wf.item.tag !== "parked_migration");
          if (isTerminalItem(wf.item)) break;
        } else {
          await advanceStage({ type: "runtime_unavailable" });
          await condition(() => wf.item.tag !== "parked_runtime");
          if (isTerminalItem(wf.item)) break;
          await advanceStage({ type: "runtime_available" });
        }
        continue;
      }

      runtimeManifestRef = rt.runtimeManifestRef;
      previousRuntimeDigest = rt.stageRuntimeRef;
      await advanceStage({
        type: "runtime_resolved",
        runtimeDigest: rt.stageRuntimeRef,
        componentDigests: [rt.stageRuntimeRef, rt.runtimeManifestRef],
      });
    }

    if (isTerminalItem(wf.item)) break;

    // Optional human-step request (covers human fallback refusal without waiting).
    if (planForStage.requestHumanStep !== undefined) {
      effectSeq += 1;
      const rawHs = await callActivity(
        "humanDesk.requestStep.v1",
        CONTROL_ACTIVITY_OPTIONS,
        planForStage.requestHumanStep,
      );
      if (isHumanStepRefusal(rawHs)) {
        lastRefusal = rawHs;
        await recordTransition("human_step_request", `refused:${rawHs.reason}`);
      } else {
        const hsRef = expectObject<HumanStepRef>(rawHs, "stepId", "humanDesk.requestStep.v1");
        await openHumanStepForAssignment(hsRef.stepId, planForStage.requestHumanStep.assignmentId, false);
      }
    }

    // Fan-out planning step.
    if (currentStage()?.tag === "planning") {
      await advanceStage({
        type: "plan_accepted",
        taskIds: planForStage.tasks.map((t) => t.taskId),
      });
    }

    // Execute stage tasks (fan-out + joins inside WorkItemWorkflow).
    tasks.clear();
    assignmentToRun.clear();
    activeRunChildren.clear();
    const taskPlansById = new Map<AssignmentId, StageTaskPlan>();
    for (const tp of planForStage.tasks) {
      taskPlansById.set(tp.taskId, tp);
      tasks.set(tp.taskId, { tag: "pending", assignmentId: tp.taskId });
    }

    let stageFailedAssignment: AssignmentId | null = null;
    const inFlightPromises = new Map<AssignmentId, Promise<void>>();

    const startReadyTasks = async (): Promise<void> => {
      for (const [aid, taskState] of tasks) {
        if (taskState.tag === "pending") {
          const tp = taskPlansById.get(aid);
          const deps = tp?.dependsOn ?? [];
          const allDepsDone = deps.every((depId) => {
            const depState = tasks.get(depId);
            return depState !== undefined && depState.tag === "done";
          });
          if (allDepsDone) {
            const fx = applyTaskEvent(aid, { type: "deps_satisfied" });
            await executeWorkEffects(fx);
          }
        }

        const refreshed = tasks.get(aid);
        if (refreshed?.tag === "ready" && !inFlightPromises.has(aid) && wf.item.tag === "running") {
          const tp = taskPlansById.get(aid);
          if (tp === undefined) continue;
          effectSeq += 1;
          const runId = makeRunId(`${itemId}_${currentStageId}_${traversalSeq}_${aid}_${effectSeq}`);
          const fx = applyTaskEvent(aid, { type: "run_started", runId });
          await executeWorkEffects(fx);
          assignmentToRun.set(aid, runId);
          heldTurnSlots += 1;

          const runStart: RunStart = {
            projectId,
            itemId,
            traversalId,
            assignmentId: aid,
            runId,
            provider: tp.provider,
            profileId: tp.profileId,
            stageRuntime: {
              projectId,
              itemId,
              traversalId,
              itemManifestRef,
              runtimeManifestRef,
              selectionRevision: traversalSeq,
              settingsSnapshotRef: "snap_default",
              compatibilityEvidenceRef: "compat_default",
            },
          };

          const child = await startChild("session.RunWorkflow.v1", {
            workflowId: `run/${runId}`,
            parentClosePolicy: ParentClosePolicy.REQUEST_CANCEL,
            args: [runStart],
          });
          activeRunChildren.set(runId, child);

          const p = child
            .result()
            .then(async (rawOutcome) => {
              activeRunChildren.delete(runId);
              inFlightPromises.delete(aid);
              if (heldTurnSlots > 0) heldTurnSlots -= 1;
              const outcome = expectVariant<RunOutcome>(
                rawOutcome,
                ["completed", "failed", "superseded", "cancelled"],
                "session.RunWorkflow.v1",
              );
              const cur = tasks.get(aid);
              if (cur === undefined || isTerminalTask(cur)) return;
              if (outcome.variant === "completed") {
                const doneFx = applyTaskEvent(aid, { type: "result_accepted", resultRef: outcome.resultRef });
                await executeWorkEffects(doneFx);
              } else if (outcome.variant === "failed") {
                stageFailedAssignment = aid;
                const failFx = applyTaskEvent(aid, { type: "failed_after_retries" });
                await executeWorkEffects(failFx);
              }
            })
            .catch(() => {
              activeRunChildren.delete(runId);
              inFlightPromises.delete(aid);
              if (heldTurnSlots > 0) heldTurnSlots -= 1;
            });
          inFlightPromises.set(aid, p);
        }
      }
    };

    let reselectRequested = false;
    while (!isTerminalItem(currentItem()) && currentStage()?.tag === "running") {
      if (signals.revocation !== null) {
        const rev = signals.revocation;
        signals.revocation = null;
        const nextStage = await advanceStage({
          type: "runtime_revoked",
          digests: [rev.componentDigest, ...rev.affectedManifestRefs],
        });
        if (nextStage?.tag === "resolving_runtime") {
          reselectRequested = true;
          break;
        }
      }

      await startReadyTasks();

      const allDone = [...tasks.values()].every((t) => t.tag === "done");
      if (allDone || stageFailedAssignment !== null) break;

      await condition(
        () =>
          isTerminalItem(wf.item) ||
          signals.revocation !== null ||
          stageFailedAssignment !== null ||
          [...tasks.values()].every((t) => t.tag === "done") ||
          (wf.item.tag === "running" &&
            ([...tasks.entries()].some(([id, t]) => t.tag === "ready" && !inFlightPromises.has(id)) ||
              [...tasks.values()].some(
                (t) =>
                  t.tag === "pending" &&
                  (taskPlansById.get(t.assignmentId)?.dependsOn ?? []).every(
                    (depId) => tasks.get(depId)?.tag === "done",
                  ),
              ))),
      );
    }

    if (isTerminalItem(wf.item)) break;

    if (reselectRequested && currentStage()?.tag === "resolving_runtime") {
      nextStageId = currentStageId;
      continue;
    }

    // Enter gating.
    if (stageFailedAssignment !== null) {
      await advanceStage({ type: "task_failed_after_retries", assignmentId: stageFailedAssignment });
    } else {
      await advanceStage({ type: "all_tasks_done" });
    }

    // --- Gating: gate assessment, owner approval wait (Rule W), moved-base void, ship effect ---
    let shipDisposition: "complete" | "superseded_by_route" | "refused" | "abandoned" | "needs_owner" | undefined;
    const gateFindings: { readonly findingId: Id; readonly kind: "ship_condition_unmet" | "rejected" }[] = [];
    let approvedApprovalId: Id | undefined;

    while (currentStage()?.tag === "gating" && !isTerminalItem(currentItem())) {
      if (signals.revocation !== null && !dispatchStarted) {
        const rev = signals.revocation;
        signals.revocation = null;
        const nextStage = await advanceStage({
          type: "runtime_revoked",
          digests: [rev.componentDigest, ...rev.affectedManifestRefs],
        });
        if (nextStage?.tag === "resolving_runtime") {
          reselectRequested = true;
          break;
        }
      }

      effectSeq += 1;
      const rawVerdict = await callActivity("gate.assess.v1", CONTROL_ACTIVITY_OPTIONS, {
        gateKind: "ship",
        scope: { projectId, itemId, traversalId },
        operationKey: planForStage.shipOperation?.operationKey ?? `op_${traversalId}`,
        ...(approvedApprovalId !== undefined ? { previousApprovalId: approvedApprovalId } : {}),
      });
      const verdict = expectVariant<GateVerdict>(rawVerdict, ["passed", "failed", "owner_required"], "gate.assess.v1");

      if (verdict.variant === "owner_required") {
        // Release turn slot and run leases while waiting for owner approval (Rule W).
        heldTurnSlots = 0;
        effectSeq += 1;
        await callActivity("lease.release.v1", CONTROL_ACTIVITY_OPTIONS, {
          reason: "run_enters_wait",
          stageDeclaresHold: false,
        });

        effectSeq += 1;
        const rawAppr = await callActivity("approval.request.v1", CONTROL_ACTIVITY_OPTIONS, {
          variant: "open",
          scope: { projectId, itemId, traversalId },
          authorizationRef: verdict.assessmentRef,
          proposalRef: verdict.assessmentRef,
          approvalScope: verdict.approvalScope,
        });
        const appr = expectObject<ApprovalRef>(rawAppr, "approvalId", "approval.request.v1");
        activeApprovalId = appr.approvalId;
        signals.approval = null;

        await condition(() => signals.approval !== null || isTerminalItem(wf.item) || signals.revocation !== null);
        if (isTerminalItem(wf.item)) break;
        if (signals.revocation !== null) continue;

        const resolved = currentApproval();
        signals.approval = null;
        activeApprovalId = null;

        if (resolved === null) continue;

        if (resolved.state === "approved") {
          approvedApprovalId = resolved.approvalId;
          continue;
        }

        if (
          resolved.state === "voided" &&
          (resolved.voidCause === "target_changed" || resolved.voidCause === "digest_changed")
        ) {
          // Base moved or digest changed: invalidate approval and route to rework without dispatch.
          shipDisposition = "superseded_by_route";
          gateFindings.push({ findingId: verdict.assessmentRef, kind: "ship_condition_unmet" });
          await advanceStage({ type: "all_gates_resolved", findings: [verdict.assessmentRef] });
          break;
        }

        shipDisposition = "refused";
        gateFindings.push({ findingId: verdict.assessmentRef, kind: "rejected" });
        await advanceStage({ type: "all_gates_resolved", findings: [verdict.assessmentRef] });
        break;
      }

      if (verdict.variant === "failed") {
        shipDisposition = "refused";
        gateFindings.push({ findingId: verdict.assessmentRef, kind: "rejected" });
        await advanceStage({ type: "all_gates_resolved", findings: [verdict.assessmentRef] });
        break;
      }

      // Verdict passed: if there is a ship effect operation, stay in gating through dispatch + recordAccepted.
      if (planForStage.shipOperation !== undefined) {
        const finalPlan = await runShipEffectOperation(
          planForStage.shipOperation,
          approvedApprovalId ?? verdict.assessmentRef,
        );
        if (finalPlan.tag === "complete") {
          shipDisposition = "complete";
        } else if (finalPlan.tag === "refused") {
          shipDisposition = "refused";
        } else if (finalPlan.tag === "superseded_by_route") {
          shipDisposition = "superseded_by_route";
        } else {
          shipDisposition = "needs_owner";
        }
      }

      // Apply any revocation deferred during dispatch settlement before leaving gating.
      if (deferredRevocations.length > 0) {
        const deferred = deferredRevocations.shift();
        revocationDeferred = deferredRevocations.length > 0;
        if (deferred !== undefined) {
          const nextStage = await advanceStage({
            type: "runtime_revoked",
            digests: [deferred.componentDigest, ...deferred.affectedManifestRefs],
          });
          if (nextStage?.tag === "resolving_runtime") {
            reselectRequested = true;
            break;
          }
        }
      }

      await advanceStage({ type: "all_gates_resolved", findings: [] });
      break;
    }

    if (isTerminalItem(wf.item)) break;

    if (reselectRequested) {
      nextStageId = currentStageId;
      continue;
    }

    const exitedStage = currentStage();
    if (exitedStage === null || exitedStage.tag !== "exited") break;

    // --- Routing after traversal exit ---
    const resolvedOutcome = resolveRoutingOutcome(exitedStage, {
      findings: gateFindings,
      ...(shipDisposition !== undefined ? { shipOperation: shipDisposition } : {}),
    });

    const routeRes = route({
      def,
      stageId: currentStageId,
      outcome: resolvedOutcome.outcome,
      counters: edgeCounters,
      extensions,
    });

    if (!routeRes.ok || routeRes.value.decision === "escalate") {
      const fx = applyItemEvent({ type: "pipeline_stopped", reasonRef: resolvedOutcome.reason });
      await executeWorkEffects(fx);
      await recordTransition("running", wf.item.tag);
      break;
    }

    if (routeRes.value.decision === "choose") {
      const firstCandidate = routeRes.value.candidates[0];
      if (firstCandidate === undefined) break;
      const chosenRes = route({
        def,
        stageId: currentStageId,
        outcome: resolvedOutcome.outcome,
        counters: edgeCounters,
        extensions,
        chosenEdgeId: firstCandidate.edgeId,
      });
      if (!chosenRes.ok || chosenRes.value.decision !== "take") break;
      edgeCounters = chosenRes.value.counters;
      nextStageId = chosenRes.value.edge.to.variant === "stage" ? chosenRes.value.edge.to.stageId : null;
      continue;
    }

    edgeCounters = routeRes.value.counters;
    completedTraversalsInRun += 1;
    const takenEdge = routeRes.value.edge;
    await recordTransition(currentStageId, takenEdge.edgeId);

    if (takenEdge.to.variant === "stage") {
      nextStageId = takenEdge.to.stageId;
    } else if (takenEdge.to.variant === "terminate") {
      const outcomeId = takenEdge.to.outcomeId;
      nextStageId = null;
      const termDef = def.definition.terminationOutcomes.find((o) => o.outcomeId === outcomeId);
      if (termDef?.successful === true) {
        const fx = applyItemEvent({
          type: "pipeline_completed",
          committedOutputs,
          dispositions: [],
        });
        await executeWorkEffects(fx);
        await recordTransition("running", wf.item.tag);
      } else {
        const fx = applyItemEvent({ type: "pipeline_stopped", reasonRef: outcomeId });
        await executeWorkEffects(fx);
        await recordTransition("running", wf.item.tag);
      }
    } else {
      nextStageId = null;
    }
  }

  // --- Phase 4: Observe window after delivery ---
  if (wf.item.tag === "delivered") {
    await sleep(observeWindowMs);
    const fx = applyItemEvent({ type: "observe_window_elapsed" });
    await executeWorkEffects(fx);
    await recordTransition("delivered", wf.item.tag);
  }

  // Wait for any in-flight Update or signal handlers (e.g. a cancel Update) to return cleanly.
  await condition(allHandlersFinished);

  return {
    itemState: wf.item,
    effectSeq,
    edgeCounters,
    continueAsNewCount,
  };
}
