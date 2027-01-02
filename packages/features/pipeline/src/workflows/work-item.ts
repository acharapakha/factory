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
  RoundHistory,
  SuccessorRequestedSignal,
  WorkDefinition,
} from "@acharapakha/factory-contracts";
import { type ItemEvent, type ValidWorkType, validateWorkType } from "@acharapakha/factory-domain/work";
import {
  ApplicationFailure,
  allHandlersFinished,
  defineQuery,
  patched,
  setHandler,
  uuid4,
  workflowInfo,
} from "@temporalio/workflow";
import {
  commandRefusal,
  hasEnded,
  intakeEvaluation,
  isOver,
  isStarting,
  legacyNextRound,
  migrationTarget,
  type NextStage,
  nextRound,
  noteAnswer,
  planProblem,
  retryDelay,
  sameCommand,
  ships,
} from "./decisions.ts";
import { continueAsNew, receiveSignal, receiveUpdate } from "./generated/calls.ts";
import { orNull } from "./io.ts";
import { ItemEnded, ItemRun, RoundEnded, reasonOf } from "./item-run.ts";
import { countsAsTry, type EndReason, isRoutineReturn, reported } from "./reasons.ts";
import {
  itemEndEnabled,
  progressBackoffEnabled,
  roundFailureEnabled,
  roundsEnabled,
  roundThinkingEnabled,
  unlimitedReturnsEnabled,
} from "./round-patch.ts";
import { finishMerge } from "./ship-stage.ts";
import { resumeBrief, resumePlanTickets, resumePublication, routeShip, traverse } from "./traversal.ts";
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

const MAX_FAILED_PREPARATIONS = 5;
/** The host was away or nothing was free, the runner was full, or its container engine didn't answer. All of that passes. */
const PASSING_CHECKS = [undefined, "host_busy", "engine_unavailable"];
/** The run already waited as long as it may. */
const QUOTA_WAIT_OVER = "preparation_failed:quota_wait_over";
const isUnprepared = (reason: EndReason) => reason.split(":")[0] === "preparation_failed";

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
  const { kind: _, intake, waiters, recovery: _recovery, ...config } = start;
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
  const recovery = input.kind === "start" && input.recovery;
  if (recovery && itemEndEnabled()) {
    const { status: tag, revision, effectSeq, manifestId, visit, committedOutputs } = recovery;
    const { itemId, workDefinition } = state;
    const { typeId, requiredOutputs } = workDefinition;
    const workType = { id: typeId, requiredOutputs: requiredOutputs.map((o) => o.outputId) };
    const open = { itemId, waiters: input.waiters, workType };
    state.item =
      tag === "paused"
        ? { ...open, tag, by: "human" }
        : tag === "awaiting_type"
          ? { ...open, tag, proposed: workType }
          : { ...open, tag };
    state.revision = revision;
    state.effectSeq = effectSeq;
    state.joins = recovery.joins ?? 0;
    state.itemManifestRef = manifestId ?? null;
    state.committedOutputs = [...committedOutputs];
    if (visit) {
      const { stageId, traversalSeq, traversalId } = visit;
      state.nextStageId = stageId;
      state.traversalSeq = traversalSeq;
      state.closedTraversalId = traversalId;
      const { earlier = 0 } = recovery;
      if (visit.roundHistory) state.roundHistory = visit.roundHistory;
      // A visit stores only every third count. Without this each lost workflow would begin again at one.
      else if (earlier > 0)
        state.roundHistory = { count: earlier, ends: Array(earlier).fill({ reason: "workflow_failed" }) };
      state.stage = {
        tag: "exited",
        traversal: { itemId, stageId, traversalSeq },
        outcome: { variant: "passed" },
        findings: [],
      };
      if (recovery.publishing) state.planPublicationTraversalId = traversalId;
      if (recovery.chosen && !committedOutputs.includes("brief")) state.chosenBriefTraversalId = traversalId;
    }
    if (typeId === "research" && committedOutputs.includes("brief")) state.resumeAt = "investigate";
  }
  const run = new ItemRun(state, recovery ? recovery.commandKey : undefined);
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
  if (!isOver(state.item)) {
    try {
      const def = validWorkType(config.workDefinition);
      const problem = planProblem(def, config.stagePlans);
      if (problem !== null) throw ApplicationFailure.nonRetryable(problem, "invalid_request");
      if (recovery && itemEndEnabled()) goesOn = await restart(run, "workflow_failed");
      else if (state.settlingRoundReason) {
        const reason = state.settlingRoundReason;
        delete state.settlingRoundReason;
        goesOn = await restart(run, reason, true);
      } else if (state.round?.settling && roundsEnabled()) {
        delete state.round.settling;
        goesOn = await restart(run, state.round.reason, true);
      } else goesOn = await work(run, def);
    } catch (error) {
      if (!(error instanceof ItemEnded)) {
        if (!roundsEnabled()) return legacyFailure(run, error);
        goesOn = await restart(run, error instanceof RoundEnded ? error.reason : "workflow_failed");
      }
    }
  }
  while (state.item.tag === "stopping" || state.item.tag === "delivered") {
    goesOn = false;
    try {
      if (state.item.tag === "stopping") await finishCancel(run);
      else {
        await run.settle(() => false, state.observeWindowMs);
        await run.item({ type: "observe_window_elapsed" });
      }
    } catch (error) {
      if (!roundsEnabled()) return legacyFailure(run, error);
      await restart(run, state.lastEscalation ?? "workflow_failed", true);
    }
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

/** A refusal here has the same consequence as one in the stage. Never abandon a merge or a cancellation. */
async function restart(run: ItemRun, reason: EndReason, retry = false): Promise<boolean> {
  const { state } = run;
  let delay = state.merge?.delay ?? 0;
  for (;;) {
    try {
      if (retry) {
        if (progressBackoffEnabled()) {
          // Storage and shipment reconciliation are retried independently of the ends of working rounds.
          delay = retryDelay(delay);
          if ((state.merge || state.behind) && itemEndEnabled() && !isOver(state.item)) {
            if (state.merge) state.merge.delay = delay;
            noteRoundFailure(state, reason, `reconcile:${state.merge?.operationId ?? state.nextStageId}`);
            await pauseForRetry(run, reason, delay).catch(() => legacyPauseBeforeRound(run, delay, 0));
          } else await legacyPauseBeforeRound(run, delay, 0);
        } else {
          state.round ??= { reason, delayMs: 0 };
          await legacyWaitForRound(run, reason, state.round.headRevision);
        }
      }
      const resumed = await resumeStored(run, reason, retry);
      if (resumed !== null) {
        if (state.roundFailure?.step.startsWith("reconcile:") && patched("clear-settled-reconciliation-failure"))
          delete state.roundFailure;
        return resumed;
      }
      if (itemEndEnabled()) reason = state.lastEscalation ?? reason;
      const { historyLength, continueAsNewSuggested } = workflowInfo();
      if (historyLength >= state.historySoftLimit || continueAsNewSuggested) {
        const progressBackoff = progressBackoffEnabled();
        if (progressBackoff || state.round) {
          await run.settle(allHandlersFinished);
          if (progressBackoff) state.settlingRoundReason = reason;
          else if (state.round) state.round.settling = true;
          return !isOver(state.item);
        }
      }
      retry = true;
    } catch (error) {
      if (error instanceof RoundEnded) reason = error.reason;
      retry = true;
    }
  }
}

/** No task, setup request or command handler can cross the round boundary. */
async function resumeStored(run: ItemRun, reason: EndReason, waited: boolean): Promise<boolean | null> {
  const { state } = run;
  const { projectId, itemId } = state;
  await run.cancelTasks("workflow_failed").catch(() => run.tellRuns("workflow_failed"));
  await run.runsClosed();
  await run.settle(() => !run.openRuns().length && !run.asksForSetup() && allHandlersFinished());
  const read = async () => {
    const call = run.call.readRound({ projectId, itemId });
    const stored = await (state.merge && itemEndEnabled() ? orNull(call) : call);
    if (!stored) return null;
    delete state.behind;
    if (stored.revision >= (state.revision ?? 0) || !itemEndEnabled()) return stored;
    state.behind = true;
    state.lastEscalation = "workflow_failed";
    return null;
  };
  let stored = await read();
  if (!stored) return null;
  const lost = stored.revision < (state.revision ?? 0);
  state.revision = stored.revision;
  if (run.pendingMove?.tag === stored.status) state.item = run.pendingMove;
  if (stored.status === "delivered" || stored.status === "closed" || stored.status === "cancelled")
    state.item = { tag: stored.status, itemId };
  if (stored.status === "failed") state.item = { tag: "failed", itemId, reasonRef: "workflow_failed" };
  if (hasEnded(state.item)) return false;
  reason = run.shown() ?? reason;
  state.lastEscalation = reason;
  if (lost) {
    if (stored.status === "received" && "waiters" in state.item)
      state.item = { tag: "received", itemId, waiters: state.item.waiters };
    await run.item({ type: "pipeline_stopped", reasonRef: "workflow_failed" });
    return false;
  }
  while (stored.shipment && !state.merge && !run.merged && !stored.mergedOperationId && state.item.tag !== "stopping") {
    const { traversalId, operationId, stepId, publication } = stored.shipment;
    const scope = { projectId, itemId, traversalId };
    let settled = false;
    let refusal: EndReason | undefined;
    if (publication) {
      if (state.item.tag === "running") {
        const answer = await run.finish(
          orNull(run.call.dispatchStep({ operationId, stepId, scope, ...publication, dispatchAttemptId: uuid4() })),
        );
        settled =
          answer?.receiptState === "observed" ||
          answer?.receiptState === "verified" ||
          answer?.receiptState === "uncertain" ||
          answer?.receiptState === "denied";
        if (answer?.receiptState === "denied") {
          refusal = reported(answer.recoveryRef ?? "approval_outdated");
          await run.finish(orNull(run.call.settleRound({ operationId, stepId, scope })));
        }
      }
    } else {
      const proof = await run.finish(orNull(run.call.settleRound({ operationId, stepId, scope })));
      if (proof && "variant" in proof) {
        const absent = proof.variant === "absent" && proof.authoritative;
        settled = proof.variant === "present_matching" || absent;
        if (absent) refusal = stepId === "merge" ? "merge_refused" : "ship_refused";
      } else if (proof?.code === "shipment_refused") {
        settled = true;
        refusal = reason === "workflow_failed" ? "ship_refused" : reason;
      }
    }
    if (settled) {
      const next = await read();
      if (!next) return null;
      if (
        next.shipment?.operationId !== operationId ||
        next.shipment.stepId !== stepId ||
        (publication && !next.shipment.publication)
      ) {
        stored = next;
        state.revision = stored.revision;
        if (refusal) reason = state.lastEscalation = refusal;
        continue;
      }
    }
    if (!progressBackoffEnabled() && (!state.round || state.round.headRevision !== stored.headRevision))
      state.round = legacyNextRound(undefined, reason, stored.headRevision);
    return null;
  }
  const verify = itemEndEnabled();
  const operationId = (verify && state.merge?.operationId) || stored.mergedOperationId;
  if (operationId) {
    await run.runningAfterMerge();
    if (verify && state.merge && !waited) return state.item.tag === "stopping" ? false : null;
    if (verify) state.merge ??= { operationId };
    const saved = stored.mergedOperationId === operationId ? stored.mergedAcceptance : undefined;
    const acceptance = (verify && state.merge?.acceptance) || saved;
    const traversalId = acceptance?.scope.traversalId;
    if (
      acceptance &&
      traversalId &&
      (verify ||
        !run.merged ||
        state.shipPhase === "recording" ||
        state.shipPhase === "verifying_main" ||
        state.shipPhase === "waiting_repair")
    ) {
      const scope = { projectId, itemId, traversalId };
      state.shipPhase = "recording";
      const exit = await finishMerge(run, scope, acceptance, operationId, {
        ...scope,
        stageId: state.nextStageId,
        assessmentRef: acceptance.approvalId,
        outputs: [],
        checkpoints: [],
      });
      const next = await routeShip(run, validWorkType(state.workDefinition), scope, exit);
      if (next.to !== "stopped") {
        state.lastEscalation = null;
        return advanceStage(run, next);
      }
      reason = state.lastEscalation = next.reason;
    }
    if (verify) {
      if (!acceptance || !traversalId) state.lastEscalation = "acceptance_not_recorded";
      return state.item.tag === "stopping" ? false : null;
    }
    run.merged ??= { operationId };
  }
  if (!verify && run.merged) {
    await run.runningAfterMerge();
    await run.item(
      { type: "pipeline_completed", committedOutputs: state.committedOutputs ?? [], dispositions: [] },
      { operationId: run.merged.operationId },
      run.merged.evidence?.acceptedRevisionRef ? run.merged.evidence : undefined,
      reason,
    );
    return false;
  }
  if (state.item.tag === "stopping") return false;
  if (stored.denied) {
    await run.item({ type: "human_cancel", openTasks: [] }, { causeRef: itemId });
    return false;
  }
  if (state.planPublicationTraversalId || state.chosenBriefTraversalId) {
    await waitForRound(run, reason);
    return !isOver(state.item);
  }
  const published = stored.completedPublication;
  if (published && state.operation?.operationKey === published.operationKey) {
    const next = await resumePublication(
      run,
      validWorkType(state.workDefinition),
      published.traversalId,
      published.operationKey,
    );
    if (next.to !== "stopped" || next.afterMerge) {
      state.lastEscalation = null;
      return advanceStage(run, next);
    }
    reason = state.lastEscalation = next.reason;
  }
  if (run.intakeSignal) state.admission = run.intakeSignal;
  if (state.item.tag === "parked_runtime") await run.item({ type: "runtime_available" });
  const worked = state.stage && state.stage.tag !== "pending" && roundThinkingEnabled();
  const progressBackoff = progressBackoffEnabled();
  let count = 0;
  if (worked && progressBackoff) countRound(state, reason, stored.headRevision, stored.finishedRevision);
  else if (worked) {
    state.roundHistory = endedRound(state, reason, stored.headRevision, stored.finishedRevision);
    count = pausingCount(state, state.roundHistory);
  }
  const refusedAt =
    reason === "task_text_unsafe" || reason === "task_text_unusable" ? state.stage?.traversal.stageId : undefined;
  // A plan review that never began says nothing about the report. Only the review is due again, on the same base.
  const reviewAgain =
    state.workDefinition.typeId === "research" &&
    (refusedAt === "review" || (isUnprepared(reason) && state.stage?.traversal.stageId === "review"));
  if (!reviewAgain) state.enteringRound = true;
  if (refusedAt !== undefined) state.refreshTicket = true;
  const failedStage = state.stage?.traversal.stageId ?? state.nextStageId;
  state.nextStageId = reviewAgain
    ? "review"
    : stored.implemented
      ? "implement"
      : (state.resumeAt ?? state.workDefinition.initialStage);
  state.stage = null;
  state.tasks = {};
  state.setups = {};
  state.revokedRuns = {};
  state.stoppedRuns = [];
  state.unfinishable = null;
  state.awaitedEvidence = null;
  state.approval = null;
  state.operation = null;
  state.ciWaitUntil = null;
  state.shipPhase = null;
  delete state.reviewingJoin;
  delete state.secondLookAt;
  if (state.pushTried || state.pushProved !== undefined) Object.assign(state, { pushTried: false, joinFirst: true });
  state.edgeCounters = {};
  state.joinsBeforeRound = state.joins;
  state.replacements = 0;
  state.usedApprovals = state.usedApprovals.slice(-1);
  const scanReason = reason.split(":")[0];
  const scanRefused = scanReason === "change_unscannable";
  if (progressBackoff || scanRefused || scanReason === "scan_unavailable")
    await waitForRound(
      run,
      reason,
      stored.finishedRevision,
      scanRefused ? "change_unscannable" : refusedAt,
      failedStage,
    );
  else if (!waited || stored.headRevision !== state.round?.headRevision)
    await legacyWaitForRound(run, reason, stored.headRevision, count);
  else if (count >= 3) await legacyPauseBeforeRound(run, 0, count);
  else await run.settle(allHandlersFinished);
  return true;
}

/**
 * `refusedAt` is the stage whose task was refused before its agent began. The next round puts that task together anew.
 * If the same refusal follows, no further try can help by itself, so the item stands still until somebody resumes it.
 * A failed preparation in between says nothing about the task, so the refusal still counts. The same failed preparation
 * can pass by itself, so the item stands still only once it came `MAX_FAILED_PREPARATIONS` times in a row. Only the
 * eight days of waiting for a used-up quota are not begun anew.
 */
async function waitForRound(
  run: ItemRun,
  reason: EndReason,
  headRevision?: string,
  refusedAt?: string,
  failedStage = run.state.stage?.traversal.stageId ?? run.state.nextStageId,
) {
  const { state } = run;
  const last = state.round;
  const again =
    refusedAt !== undefined &&
    last?.refusedAt === refusedAt &&
    (refusedAt === "change_unscannable" || (last.refusal ?? last.reason) === reason);
  const unprepared = isUnprepared(reason);
  const counts = unprepared && !PASSING_CHECKS.includes(reason.split(":")[1]);
  const failures = counts ? (last?.reason === reason ? (last.failures ?? 0) : 0) + 1 : undefined;
  const round = {
    ...nextRound(last, reason, headRevision),
    ...(refusedAt !== undefined && { refusedAt }),
    ...(unprepared &&
      last?.refusedAt !== undefined && { refusedAt: last.refusedAt, refusal: last.refusal ?? last.reason }),
    ...(failures !== undefined && { failures }),
  };
  state.round = round;
  noteRoundFailure(
    state,
    reason,
    `stage:${failedStage}`,
    headRevision !== undefined && headRevision !== last?.headRevision,
  );
  if (
    !again &&
    reason !== QUOTA_WAIT_OVER &&
    reason.split(":")[0] !== "scan_unavailable" &&
    (failures ?? 0) < MAX_FAILED_PREPARATIONS
  )
    return pauseForRetry(run, reason, round.delayMs);
  if (state.item.tag === "running") await run.item({ type: "human_pause" }, undefined, undefined, reason);
  await run.settle(allHandlersFinished);
}

function noteRoundFailure(state: WorkItemState, reason: EndReason, step: string, progressed = false) {
  if (!roundFailureEnabled()) return;
  if (isRoutineReturn(reason) && patched("routine-returns-are-not-failures")) {
    delete state.roundFailure;
    return;
  }
  const previous = state.roundFailure;
  const same = !progressed && previous?.step === step && previous.failure.reason === reason;
  const latestAt = new Date(Date.now()).toISOString();
  state.roundFailure = {
    step,
    failure: {
      reason,
      count: same ? previous.failure.count + 1 : 1,
      firstAt: same ? previous.failure.firstAt : latestAt,
      latestAt,
    },
  };
}

async function pauseForRetry(run: ItemRun, reason: EndReason, delayMs: number) {
  const { state } = run;
  if (delayMs > 0 && !isOver(state.item)) {
    const until = Date.now() + delayMs;
    const pauses = run.pauses;
    try {
      await run.waitsForRound({ at: new Date(until).toISOString(), reason });
      await run.settle(
        () => isOver(state.item) || run.pauses !== pauses || state.roundRetry === undefined,
        Math.max(0, until - Date.now()),
      );
    } finally {
      if (state.roundRetry) await run.waitsForRound(undefined);
    }
  }
  await run.settle(allHandlersFinished);
}

async function legacyWaitForRound(run: ItemRun, reason: EndReason, headRevision?: string, count = 0) {
  const { state } = run;
  state.round = legacyNextRound(state.round, reason, headRevision);
  await legacyPauseBeforeRound(run, state.round.delayMs, count);
}

function endedRound(
  state: WorkItemState,
  reason: EndReason,
  headRevision?: string,
  writerRevision?: string,
): RoundHistory {
  const { roundHistory: history, roundStartedAt } = state;
  delete state.roundStartedAt;
  return {
    count: (history?.count ?? 0) + 1,
    ends: [
      ...(history?.ends ?? []),
      {
        reason,
        ...(headRevision && { headRevision }),
        ...(writerRevision && writerRevision !== headRevision && { writerRevision }),
        ...(roundStartedAt !== undefined && { durationMs: Date.now() - roundStartedAt }),
      },
    ],
  };
}

/** Leaves out an end that says nothing about the change. Earlier histories count all, because a timer depends on it. */
function countRound(state: WorkItemState, reason: EndReason, headRevision?: string, writerRevision?: string) {
  if (countsAsTry(reason)) state.roundHistory = endedRound(state, reason, headRevision, writerRevision);
  else delete state.roundStartedAt;
}

/**
 * Only a shipping stage opens approvals, and no other stage is entered while one is open. So after a round that ended
 * before shipping nobody can answer an approval in vain during the pause. The other rounds go on without this pause.
 */
function pausingCount({ stage, stagePlans }: WorkItemState, { count }: RoundHistory) {
  const plan = stage && stagePlans[stage.traversal.stageId];
  return plan && !ships(plan) ? count : 0;
}

async function legacyPauseBeforeRound(run: ItemRun, delayMs: number, count: number) {
  const { state } = run;
  const finishing = isOver(state.item);
  const pauses = run.pauses;
  const minimum = count < 3 ? 0 : 60_000 * Math.min(60, 2 ** (count - 3));
  await run.settle(
    () => (!finishing && isOver(state.item)) || (minimum > 0 && (state.item.tag === "paused" || run.pauses !== pauses)),
    Math.max(delayMs, minimum),
  );
  await run.settle(allHandlersFinished);
}

/** Takes the item through its stages. True when its history is long enough to go on as a new run, which holds no run. */
async function work(run: ItemRun, def: ValidWorkType): Promise<boolean> {
  const { state } = run;
  if (isStarting(state.item) && !(await admit(run, def))) return false;
  if (state.pauseAtStart) {
    if (state.item.tag === "running") await run.item({ type: "human_pause" }, { commandKey: state.pauseAtStart });
    delete state.pauseAtStart;
  }
  for (;;) {
    const publishingPlan = state.planPublicationTraversalId;
    const chosenBrief = state.chosenBriefTraversalId;
    if (!publishingPlan && !chosenBrief) {
      await migrate(run);
      await refreshTicket(run);
    }
    const next = publishingPlan
      ? await resumePlanTickets(run, def, publishingPlan)
      : chosenBrief
        ? await resumeBrief(run, def, chosenBrief)
        : await traverse(run, def);
    if (next) {
      const more = await advanceStage(run, next);
      if (publishingPlan) delete state.planPublicationTraversalId;
      if (!more) return false;
    }
    const { historyLength, continueAsNewSuggested } = workflowInfo();
    if (next && historyLength < state.historySoftLimit && !continueAsNewSuggested) continue;
    // No run is open here; with every handler answered, `state` is all there is to carry.
    await run.waitUntil(allHandlersFinished);
    return true;
  }
}

/**
 * After a refused task, stores the ticket as the tracker has it at the start of the next try. No agent starts on the
 * earlier text, so the item waits while the ticket can't be read.
 */
async function refreshTicket(run: ItemRun) {
  const { state } = run;
  const { projectId, itemId } = state;
  let delay = 0;
  while (state.refreshTicket) {
    await run.running();
    const { pauses } = run;
    const answer = await run.during(orNull(run.call.refreshTicket({ projectId, itemId })));
    if (!answer) {
      delay = retryDelay(delay);
      noteRoundFailure(state, "ticket_unread", "refreshTicket");
      await pauseForRetry(run, "ticket_unread", delay);
    } else if (run.pauses === pauses) {
      delete state.refreshTicket;
      if (state.roundFailure?.step === "refreshTicket") delete state.roundFailure;
    }
  }
}

async function advanceStage(run: ItemRun, next: NextStage): Promise<boolean> {
  const { state } = run;
  state.edgeCounters = next.counters;
  if (next.to === "plan_publication") return true;
  const merged =
    next.to !== "stage" &&
    (run.outsideMerged ||
      state.operation?.tag === "complete" ||
      state.shipPhase === "shipped" ||
      (next.to === "stopped" && next.afterMerge));
  await (merged ? run.runningAfterMerge() : run.running());
  if (next.to === "stopped") {
    if (next.afterMerge && state.item.tag === "stopping" && !roundsEnabled()) {
      await finishCancel(run, true);
      return false;
    }
    if (next.replayFailure) {
      state.lastEscalation = next.reason;
      await run.item({ type: "pipeline_stopped", reasonRef: next.reason });
      return false;
    }
    await run.stop(next.reason);
  }
  if (next.to === "delivered") {
    const committedOutputs = [...(state.committedOutputs ?? []), ...next.evidence.outputs.map((o) => o.outputId)];
    state.lastEscalation = next.note ?? (state.round ? null : state.lastEscalation);
    const accepted = run.merged?.evidence?.acceptedRevisionRef;
    const targetGreen = state.shipPhase === "shipped" && !!accepted && accepted === next.evidence.acceptedRevisionRef;
    const delivery = Object.values(state.stagePlans).some(ships)
      ? { kind: "change" as const, merged: !!state.merge, targetGreen }
      : { kind: "report" as const, outputsComplete: true };
    const completed: ItemEvent = { type: "pipeline_completed", delivery, committedOutputs, dispositions: [] };
    await run.item(completed, undefined, next.evidence, next.note);
    return false;
  }
  if (next.to === "stage") {
    if (next.returnReason && roundThinkingEnabled()) {
      if (progressBackoffEnabled()) {
        const { projectId, itemId } = state;
        const { headRevision, finishedRevision } = await run.outlast(run.call.readRound({ projectId, itemId }));
        countRound(state, next.returnReason, headRevision ?? finishedRevision, finishedRevision);
        await waitForRound(run, next.returnReason, finishedRevision);
      } else {
        const history = endedRound(state, next.returnReason);
        const count =
          next.returnReason === "sent_back" && unlimitedReturnsEnabled() ? history.count : pausingCount(state, history);
        if (count >= 3) await legacyPauseBeforeRound(run, 0, count);
        state.roundHistory = history;
      }
    }
    const stageId = state.stage?.traversal.stageId;
    if (!next.returnReason && stageId !== next.stageId && state.roundFailure?.step === `stage:${stageId}`)
      delete state.roundFailure;
    state.nextStageId = next.stageId;
  }
  return true;
}

/** Only histories before same-item-rounds record a terminal failure here. */
async function legacyFailure(run: ItemRun, error: unknown): Promise<never> {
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
  if (state.admission && !run.intakeSignal) run.intakeSignal = state.admission;
  while (state.intake.tag !== "admitted") {
    // A held record is assessed again on its next signal.
    await run.waitUntil(() => run.intakeSignal !== null);
    const intakeId = run.takeIntakeSignal();
    const input = { projectId, intakeId };
    if (state.intake.tag !== "admitting") {
      let assessment = await run.during(run.call.prepareAdmission(input));
      if (assessment.variant === "held" && assessment.reasonRef === "repository_read") {
        await run.intake(intakeEvaluation(assessment, lineageDepth, lineageRules.maximumDepth));
        const outcome = await run.restoreAccess(intakeId);
        if (outcome === "done") assessment = await run.during(run.call.prepareAdmission(input));
        if (assessment.variant === "held") {
          const reason = outcome === "done" ? "access_lost_again" : outcome;
          if (roundsEnabled()) await run.stop(reason);
          assessment = await run.during(run.call.dismissAdmission({ ...input, reason }));
        }
      }
      const tag = await run.intake(
        intakeEvaluation(assessment, lineageDepth, lineageRules.maximumDepth),
        assessment.variant === "refused_depth" ? assessment.triggerId : undefined,
      );
      if (tag === "dismissed" || tag === "refused_depth") return false;
      if (tag !== "admitting") continue;
    }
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
    delete state.admission;
  }
  const { value: confidence, threshold: confidenceThreshold } = typeConfidence ?? { value: 1, threshold: 1 };
  const workType = { id: typeId, requiredOutputs: def.definition.requiredOutputs.map(({ outputId }) => outputId) };
  if (state.item.tag === "received") await run.item({ type: "triage_started" });
  if (state.item.tag === "triaging")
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
