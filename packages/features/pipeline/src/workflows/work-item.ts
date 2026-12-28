// WorkItemWorkflow: one item from intake to its end. It receives, waits and continues as new; what happens at
// each point is decided in decisions.ts and the domains, and carried out by item-run, traversal and ship-stage.

import type {
  BoundIntakeSignal,
  CheckInOccurrence,
  DirectionReceived,
  HumanStepClosedSignal,
  HumanStepRequestedSignal,
  MigrationRequiredSignal,
  OwnerCommand,
  PipelineApprovalResolved,
  ReleaseRevoked,
  RunWaitSignal,
  SuccessorRequestedSignal,
  WorkDefinition,
} from "@acharapakha/factory-contracts";
import { type ValidWorkType, validateWorkType } from "@acharapakha/factory-domain/work";
import {
  ApplicationFailure,
  allHandlersFinished,
  defineQuery,
  patched,
  setHandler,
  workflowInfo,
} from "@temporalio/workflow";
import {
  commandRefusal,
  hasEnded,
  intakeEvaluation,
  migrationTarget,
  noteAnswer,
  planProblem,
  sameCommand,
} from "./decisions.ts";
import { continueAsNew, receiveSignal, receiveUpdate } from "./generated/calls.ts";
import { ItemEnded, ItemRun, reasonOf } from "./item-run.ts";
import { traverse } from "./traversal.ts";
import {
  WORK_ITEM_CURSOR_QUERY,
  WORK_ITEM_STATE_QUERY,
  type WorkflowCursor,
  type WorkItemInput,
  type WorkItemResult,
  type WorkItemSnapshot,
  type WorkItemStart,
  type WorkItemState,
} from "./types.ts";

function validWorkType(definition: WorkDefinition): ValidWorkType {
  const result = validateWorkType(definition);
  if (result.ok) return result.value;
  const errors = result.error.map(({ error }) => error).join("; ");
  throw ApplicationFailure.nonRetryable(`invalid_work_definition: ${errors}`, "invalid_work_definition");
}

/** The fields a state carried on by an earlier version of this workflow may not have. */
const added = () =>
  ({
    shipPhase: null,
    joins: 0,
    replacements: 0,
    pushTried: false,
    ciWaitUntil: null,
    unfinishable: null,
    releasedCheckIns: [],
    stoppedRuns: [],
  }) satisfies Partial<WorkItemState>;

function initialState(start: WorkItemStart, initialStage: string): WorkItemState {
  const { kind: _, intake, waiters, ...config } = start;
  return {
    ...config,
    intake: { tag: "observed", record: intake },
    item: { tag: "received", itemId: start.itemId, waiters },
    revision: null,
    effectSeq: 0,
    itemManifestRef: null,
    nextStageId: initialStage,
    traversalSeq: 0,
    closedTraversalId: null,
    edgeCounters: {},
    previousRuntime: null,
    stage: null,
    awaitedEvidence: null,
    tasks: {},
    runs: {},
    revokedRuns: {},
    setups: {},
    endedSteps: [],
    approval: null,
    ...added(),
    operation: null,
    usedApprovals: [],
    migrations: [],
    lastMigration: null,
    commands: {},
    runsStopped: false,
    lastRefusal: null,
    lastEscalation: null,
    continuedRuns: 0,
  };
}

export async function WorkItemWorkflow(input: WorkItemInput): Promise<WorkItemResult> {
  const config = input.kind === "start" ? input : input.state;
  const state =
    input.kind === "start" ? initialState(input, config.workDefinition.initialStage) : { ...added(), ...input.state };
  if (input.kind === "start" && patched("quota-wait-extends-limit")) state.quotaWaitExtends = true;
  const run = new ItemRun(state);
  let def: ValidWorkType;
  try {
    def = validWorkType(config.workDefinition);
    const problem = planProblem(def, config.stagePlans);
    if (problem !== null) throw ApplicationFailure.nonRetryable(problem, "invalid_request");
  } catch (error) {
    const [unstored] = await recordFailure(run);
    if (unstored === undefined) throw error;
    throw ApplicationFailure.nonRetryable(`${reasonOf(error)}; ${unstored}`, "cleanup_failed");
  }

  setHandler(receiveSignal("pipeline.intakeReceived.v1"), (raw) => {
    const signal = raw as BoundIntakeSignal;
    if (signal.projectId === state.projectId) run.intakeSignal = signal;
  });
  setHandler(receiveSignal("pipeline.directionReceived.v1"), (raw) => {
    const { projectId, itemId, traversalId } = raw as DirectionReceived;
    if (projectId === state.projectId && itemId === state.itemId) run.directionVisit = traversalId;
  });
  setHandler(receiveSignal("pipeline.approvalResolved.v1"), (raw) => {
    const resolved = raw as PipelineApprovalResolved;
    if (resolved.projectId === state.projectId) noteAnswer(state, resolved);
  });
  setHandler(receiveSignal("pipeline.runtimeRevoked.v1"), (raw) => {
    run.post("first", () => run.revoke(raw as ReleaseRevoked));
  });
  setHandler(receiveSignal("pipeline.migrationRequired.v1"), (raw) => {
    const signal = raw as MigrationRequiredSignal;
    if (signal.projectId === state.projectId && signal.itemId === state.itemId)
      state.migrations.push(migrationTarget(signal));
  });
  setHandler(receiveSignal("pipeline.humanStepRequested.v1"), (raw) => {
    const { projectId, stepId, assignmentId } = raw as HumanStepRequestedSignal;
    if (projectId !== state.projectId) return;
    run.post("step", () => run.openHumanStep(stepId, assignmentId));
  });
  setHandler(receiveSignal("pipeline.humanStepClosed.v1"), (raw) => {
    const closed = raw as HumanStepClosedSignal;
    if (closed.projectId === state.projectId) run.post("step", () => run.closeHumanStep(closed));
  });
  setHandler(receiveSignal("pipeline.checkInDue.v1"), (raw) => {
    const due = raw as CheckInOccurrence;
    if (due.projectId === state.projectId && due.itemId === state.itemId)
      run.post("step", () => run.releaseCheckIn(due));
  });
  setHandler(receiveSignal("pipeline.successorRequested.v1"), (raw) => {
    const { projectId, assignmentId, runId } = raw as SuccessorRequestedSignal;
    if (projectId === state.projectId) run.post("step", () => run.refuseSuccessor(runId, assignmentId));
  });
  setHandler(receiveSignal("pipeline.runWait.v1"), (raw) => {
    const wait = raw as RunWaitSignal;
    if (wait.projectId === state.projectId && wait.itemId === state.itemId) run.noteQuotaWait(wait);
  });
  setHandler(receiveUpdate("pipeline.ownerCommand.v1"), (...[raw]: unknown[]) => run.submit(raw as OwnerCommand), {
    validator: (...[raw]: unknown[]) => {
      const command = raw as OwnerCommand;
      const known = Object.hasOwn(state.commands, command.commandKey) && state.commands[command.commandKey];
      if (known) {
        if (sameCommand(known.command, command)) return;
        throw ApplicationFailure.nonRetryable("the key names another command", "IDEMPOTENCY_CONFLICT");
      }
      const refusal = commandRefusal(command, state);
      if (refusal !== null) throw ApplicationFailure.nonRetryable(refusal.message, refusal.code);
    },
  });
  setHandler(defineQuery<WorkflowCursor>(WORK_ITEM_CURSOR_QUERY), () => ({
    effectSeq: state.effectSeq,
    awaitingEvidenceIds: state.awaitedEvidence === null ? [] : [state.awaitedEvidence],
  }));
  setHandler(defineQuery<WorkItemSnapshot>(WORK_ITEM_STATE_QUERY), () => ({
    ...state,
    heldTurnSlots: run.taskStates().filter((task) => task.tag === "running").length,
  }));

  let goesOn = false;
  try {
    try {
      goesOn = await work(run, def);
    } catch (error) {
      if (!(error instanceof ItemEnded)) throw error;
    }
    if (state.item.tag === "stopping") await finishCancel(run);
    if (state.item.tag === "delivered") {
      await run.settle(() => false, state.observeWindowMs);
      await run.item({ type: "observe_window_elapsed" });
    }
  } catch (error) {
    // A defect or a refused call: nothing the item owns may outlive it, and what could not be ended is named.
    const left: string[] = await run.cancelTasks("workflow_failed").then(
      () => [],
      (cleanup: Error) => [cleanup.message],
    );
    // A run can still push, so the next item must not start before.
    await run.runsClosed();
    left.push(...(await recordFailure(run)));
    if (left.length > 0 && error instanceof Error) {
      throw ApplicationFailure.create({
        message: [reasonOf(error), ...left].join("; "),
        type: "cleanup_failed",
        nonRetryable: true,
        cause: error,
      });
    }
    throw error;
  }
  if (goesOn) {
    state.continuedRuns += 1;
    // Outside every catch: this throws, and it is no failure.
    await continueAsNew({ kind: "continue", state } satisfies WorkItemInput);
  }
  // The item has ended for everyone else; it stays only to withdraw a step the desk still opens.
  await run.settle(() => run.openRuns().length === 0 && !run.asksForSetup() && allHandlersFinished());
  const { item, effectSeq, edgeCounters, continuedRuns, lastEscalation } = state;
  return { intake: state.intake, item, effectSeq, edgeCounters, continuedRuns, lastEscalation };
}

/** Takes the item through its stages. True when its history is long enough to go on as a new run, which holds no run. */
async function work(run: ItemRun, def: ValidWorkType): Promise<boolean> {
  const { state } = run;
  if (state.item.tag === "received" && !(await admit(run, def))) return false;
  for (;;) {
    await migrate(run);
    const next = await traverse(run, def);
    state.edgeCounters = next.counters;
    const merged = state.operation?.tag === "complete" && next.to !== "stage";
    await (merged ? run.runningAfterMerge() : run.running());
    if (next.to === "stopped") {
      if (next.afterMerge && state.item.tag === "stopping") {
        await finishCancel(run, true);
        return false;
      }
      await run.stop(next.reason);
    }
    if (next.to === "delivered") {
      const committedOutputs = [...(state.committedOutputs ?? []), ...next.evidence.outputs.map((o) => o.outputId)];
      await run.item({ type: "pipeline_completed", committedOutputs, dispositions: [] }, undefined, next.evidence);
      return false;
    }
    if (next.to === "stage") state.nextStageId = next.stageId;
    const { historyLength, continueAsNewSuggested } = workflowInfo();
    if (historyLength < state.historySoftLimit && !continueAsNewSuggested) continue;
    // No run is open here; with every handler answered, `state` is all there is to carry.
    await run.waitUntil(allHandlersFinished);
    return true;
  }
}

/**
 * Stores that this workflow failed, whatever the item was doing, and gives what kept that from being stored. Without a
 * stored end the item would look at work for ever, and no other could start. A delivery stays one, and closes.
 */
async function recordFailure(run: ItemRun): Promise<string[]> {
  const { item } = run.state;
  if (item.tag !== "delivered" && hasEnded(item)) return [];
  const end = item.tag === "delivered" ? "observe_window_elapsed" : "pipeline_stopped";
  return run
    .item(end === "pipeline_stopped" ? { type: end, reasonRef: run.shown() ?? "workflow_failed" } : { type: end })
    .then(
      () => [],
      (error: unknown) => [`the end of the item is not stored (${reasonOf(error)})`],
    );
}

/**
 * Ends the cancelled item. The project is free for the next one from then on, so every run that could still push has
 * closed. What was sent was proved before the workflow came here.
 */
async function finishCancel(run: ItemRun, afterMerge = false): Promise<void> {
  const { state } = run;
  await run.settle(() => run.openRuns().length === 0);
  state.ciWaitUntil = null;
  const { operation, shipPhase } = state;
  const underWay = operation?.tag === "in_progress" || operation?.tag === "needs_owner";
  const merged = afterMerge || shipPhase === "shipped" ? "cancelled_after_merge" : null;
  await run.finishCancel(run.shown() ?? (underWay ? "cancelled_with_ship_operation_in_progress" : merged));
}

/** Takes the item from its intake signal to its first stage; false when intake turns it away. */
async function admit(run: ItemRun, def: ValidWorkType): Promise<boolean> {
  const { state } = run;
  const { projectId, itemId, lineageDepth, riskRef, typeConfidence } = state;
  const { typeId, lineageRules } = def.definition;
  for (let admitted = false; !admitted; ) {
    // A held record is assessed again on its next signal.
    await run.waitUntil(() => run.intakeSignal !== null);
    const intakeId = run.takeIntakeSignal();
    const input = { projectId, intakeId };
    let assessment = await run.during(run.call.prepareAdmission(input));
    if (assessment.variant === "held" && assessment.reasonRef === "repository_read") {
      await run.intake(intakeEvaluation(assessment, lineageDepth, lineageRules.maximumDepth));
      const outcome = await run.restoreAccess(intakeId);
      if (outcome === "done") assessment = await run.during(run.call.prepareAdmission(input));
      if (assessment.variant === "held") {
        const reason = outcome === "done" ? "access_lost_again" : outcome;
        assessment = await run.during(run.call.dismissAdmission({ ...input, reason }));
      }
    }
    const tag = await run.intake(
      intakeEvaluation(assessment, lineageDepth, lineageRules.maximumDepth),
      assessment.variant === "refused_depth" ? assessment.triggerId : undefined,
    );
    if (tag === "dismissed" || tag === "refused_depth") return false;
    if (tag !== "admitting") continue;
    const manifest = await run.during(
      run.call.resolveManifest({ projectId, itemId, admissionId: intakeId, workType: typeId, riskRef }),
    );
    state.itemManifestRef = manifest.manifestId;
    await run.intake({
      type: "admission_selected",
      itemId,
      itemManifestRef: manifest.manifestId,
      pinnedRuntimeRef: manifest.pinnedRuntimeRef ?? manifest.admittedReleaseRef,
    });
    admitted = true;
  }
  const { value: confidence, threshold: confidenceThreshold } = typeConfidence ?? { value: 1, threshold: 1 };
  const workType = { id: typeId, requiredOutputs: def.definition.requiredOutputs.map(({ outputId }) => outputId) };
  await run.item({ type: "triage_started" });
  await run.item({ type: "type_proposed", workType, confidence, confidenceThreshold });
  // `confirm_type` is still refused, so an unsure type waits here until the owner cancels.
  await run.waitUntil(() => state.item.tag === "ready");
  await run.item({ type: "pipeline_started" });
  return true;
}

/**
 * Checks every migration asked for since the last stage. Only the check is made here, so a move that is not available
 * parks the item, and an authorized one is kept in the state.
 */
async function migrate(run: ItemRun): Promise<void> {
  const { state } = run;
  await run.running();
  const { projectId, itemId, itemManifestRef, closedTraversalId, migrations } = state;
  if (itemManifestRef === null) return;
  let required = false;
  while (migrations.length > 0) {
    const target = migrations.shift() ?? null;
    if (target === null) {
      required = true;
      continue;
    }
    const checked = await run.during(
      run.call.checkMigration({
        projectId,
        itemId,
        itemManifestRef,
        ...(closedTraversalId === null ? {} : { boundaryTraversalId: closedTraversalId }),
        ...target,
      }),
    );
    if (checked.variant === "unavailable") required = true;
    state.lastMigration = checked;
  }
  if (!required) return;
  await run.running();
  await run.item({ type: "migration_required" });
  await run.running();
}
