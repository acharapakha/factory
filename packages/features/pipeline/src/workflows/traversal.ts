// One pass of the item through one stage: select the runtime, run the tasks, resolve the gates, route.

import type { Id, ResolutionScope, Scope, StageRuntime } from "@acharapakha/factory-contracts";
import type { RunId } from "@acharapakha/factory-contracts/kernel";
import { reconcileBackoffMs } from "@acharapakha/factory-domain/effects";
import type { StageState, ValidWorkType } from "@acharapakha/factory-domain/work";
import { ApplicationFailure, ParentClosePolicy, uuid4 } from "@temporalio/workflow";
import { type GateExit, type NextStage, nextStage, ships, startable, taskMove } from "./decisions.ts";
import { startChild } from "./generated/calls.ts";
import { type ItemRun, newCommandId, RuntimeRevoked } from "./item-run.ts";
import { reported } from "./reasons.ts";
import { ship } from "./ship-stage.ts";
import type { StagePlan, TaskPlan } from "./types.ts";

export async function traverse(run: ItemRun, def: ValidWorkType): Promise<NextStage> {
  const { state } = run;
  const { projectId, itemId, nextStageId: stageId } = state;
  const plan = state.stagePlans[stageId];
  if (plan === undefined) throw ApplicationFailure.nonRetryable(`stage ${stageId} has no plan`, "invalid_request");
  const scope = { projectId, itemId, traversalId: `trv_${uuid4()}` };
  state.traversalSeq += 1;
  state.tasks = Object.fromEntries(
    plan.tasks.map(({ taskId }) => [taskId, { tag: "pending", assignmentId: taskId }] as const),
  );
  state.revokedRuns = {};
  state.setups = Object.fromEntries(
    plan.tasks.flatMap(({ taskId, humanSetup }) => (humanSetup === undefined ? [] : [[taskId, { stepId: null }]])),
  );
  state.approval = null;
  state.operation = null;
  state.stage = {
    tag: "pending",
    traversal: { itemId, stageId, traversalSeq: state.traversalSeq },
    fanOut: plan.fanOut ?? false,
    previousRuntimeDigest: state.previousRuntime,
  };
  await run.enterStage({ stageId, traversalId: scope.traversalId });
  await run.stage({ type: "stage_entered" });

  let exit: GateExit | null = null;
  let trigger: ResolutionScope["trigger"] = { variant: "stage_entered" };
  const limit: Limit = {};
  while (exit === null) {
    try {
      // After a revocation: its runs have to be gone, and what they left unfinished starts again.
      await run.joinRuns();
      for (const { tag, assignmentId } of run.taskStates()) {
        if (tag === "cancelled") state.tasks[assignmentId] = { tag: "pending", assignmentId };
      }
      exit = await passThrough(run, def, plan, scope, trigger, limit);
    } catch (error) {
      state.awaitedEvidence = null;
      if (!(error instanceof RuntimeRevoked)) throw error;
      trigger = error.trigger;
    }
  }
  const exited = await run.stage({
    type: "all_gates_resolved",
    findings: "findingId" in exit ? [exit.findingId] : [],
  });
  if (exited.tag !== "exited") throw ApplicationFailure.nonRetryable("the stage did not exit", "invalid_transition");
  state.closedTraversalId = scope.traversalId;
  return nextStage(def, exited, exit, state.edgeCounters);
}

/** The stage from its runtime to its gates; a revocation throws `RuntimeRevoked` out of any wait in it. */
async function passThrough(
  run: ItemRun,
  def: ValidWorkType,
  plan: StagePlan,
  scope: Parameters<typeof selectRuntime>[1],
  trigger: ResolutionScope["trigger"],
  limit: Limit,
): Promise<GateExit> {
  const { runtime, tag } = await selectRuntime(run, scope, trigger);
  if (tag === "planning") {
    await run.stage({ type: "plan_accepted", taskIds: plan.tasks.map(({ taskId }) => taskId) });
  }
  if (!(await runTasks(run, plan, runtime, limit))) return { result: "clean" };
  const exit: GateExit = ships(plan) ? await ship(run, def, scope) : { result: "clean" };
  return exit.result === "clean" || exit.result === "shipped" ? assess(run, scope, exit) : exit;
}

/** Control's own check of a stage that would pass. Its evidence is what a delivery is recorded with. */
async function assess(
  run: ItemRun,
  { projectId, itemId, traversalId }: Parameters<typeof selectRuntime>[1],
  exit: Extract<GateExit, { result: "clean" | "shipped" }>,
): Promise<GateExit> {
  const { state } = run;
  const shipped = exit.result === "shipped";
  const accepted = shipped ? { acceptedRevisionRef: exit.revisionRef } : {};
  for (let misses = 0; ; misses += 1) {
    await (shipped ? run.runningAfterMerge() : run.running());
    const call = run.call.assessStage({
      projectId,
      itemId,
      traversalId,
      stageId: state.nextStageId,
      requestId: uuid4(),
      ...accepted,
    });
    const assessment = await (shipped ? run.finish(call) : run.during(call));
    state.awaitedEvidence = assessment.variant === "pending" ? assessment.evidenceRef : null;
    switch (assessment.variant) {
      case "passed":
        return { ...exit, evidence: assessment.evidence };
      case "pending":
        await (shipped ? run.settle : run.waitUntil).call(run, () => false, reconcileBackoffMs(misses));
        break;
      case "finding":
        return {
          result: "finding",
          findingId: assessment.findingId,
          kind: assessment.kind,
          ...(assessment.reasonRef === undefined ? {} : { reason: reported(assessment.reasonRef) }),
        };
      case "escalated":
        return { result: "escalated", findingId: assessment.findingId, reason: "stage_assessment_escalated" };
    }
  }
}

/** Selects the runtime for the stage; parks the item while there is none it may use. */
async function selectRuntime(
  run: ItemRun,
  scope: Scope & { readonly itemId: StageRuntime["itemId"]; readonly traversalId: Id },
  cause: ResolutionScope["trigger"],
): Promise<{ readonly runtime: StageRuntime; readonly tag: StageState["tag"] }> {
  const { state } = run;
  const { itemManifestRef } = state;
  if (itemManifestRef === null) throw ApplicationFailure.nonRetryable("the item has no manifest", "invalid_request");
  const { projectId, itemId, traversalId } = scope;
  let trigger = cause;
  for (let misses = 0; ; misses += 1) {
    const parked = state.stage?.tag === "blocked_runtime";
    if (!parked) await run.running();
    const settings = await run.during(run.call.snapshotSettings({ scope, applyPoint: "next_stage" }));
    const selected = await run.during(
      run.call.resolveRuntime({ projectId, itemId, traversalId, itemManifestRef, trigger }),
    );
    if (selected.variant === "revocation_not_affecting") {
      // A fact about the revocation, not a runtime: the stage, already taken back, selects again.
      trigger = { variant: "stage_entered" };
      continue;
    }
    if (
      selected.variant === "unavailable" ||
      (selected.variant === "parked" && selected.reason === "runtime_revoked")
    ) {
      if (!parked) {
        await run.running();
        await run.stage({ type: "runtime_unavailable" });
      }
      await run.waitUntil(() => false, reconcileBackoffMs(misses));
      continue;
    }
    if (parked) {
      await run.item({ type: "runtime_available" });
      await run.stage({ type: "runtime_available" });
    }
    if (selected.variant === "parked") {
      await run.running();
      await run.item({ type: "migration_required" });
      continue;
    }
    const { runtimeManifestRef, selectionRevision, compatibilityEvidenceRef } = selected;
    const { tag } = await run.stage({
      type: "runtime_resolved",
      runtimeDigest: runtimeManifestRef,
      componentDigests: [runtimeManifestRef],
    });
    state.previousRuntime = runtimeManifestRef;
    const runtime: StageRuntime = {
      projectId,
      itemId,
      traversalId,
      itemManifestRef,
      runtimeManifestRef,
      selectionRevision,
      settingsSnapshotRef: settings.snapshotRef.id,
      compatibilityEvidenceRef,
    };
    return { runtime, tag };
  }
}

/** Why a run is ended when its stage's time is over. The session knows this cause. */
const TIME_OVER = "stage_time_over";

/** When the stage has to be over. It is set as its first task may start, and a revocation doesn't move it. */
interface Limit {
  until?: number;
}

/** Runs the tasks in dependency order until all are done, or false once one failed or the time was over. */
async function runTasks(run: ItemRun, plan: StagePlan, runtime: StageRuntime, limit: Limit): Promise<boolean> {
  const { state } = run;
  if (plan.timeLimitMs !== undefined) limit.until ??= Date.now() + plan.timeLimitMs;
  const left = () => (limit.until === undefined ? undefined : limit.until - Date.now());
  for (;;) {
    // A pause holds up what comes next, but not the end of the time.
    await run.waitUntil(() => state.item.tag === "running", left());
    if ((left() ?? 1) <= 0) return timeOver(run);
    await endUnfinishable(run);
    switch (taskMove(plan.tasks, state.tasks)) {
      case "failed": {
        const failed = run.taskStates().find((task) => task.tag === "failed");
        if (failed) await run.cancelTasks(failed.assignmentId);
        await run.joinRuns();
        if (failed) await run.stage({ type: "task_failed_after_retries", assignmentId: failed.assignmentId });
        return false;
      }
      case "done":
        await run.joinRuns();
        await run.stage({ type: "all_tasks_done" });
        return true;
      case "start":
        for (const task of startable(plan.tasks, state.tasks)) await startTask(run, task, runtime);
        break;
      case "wait":
        await run.waitUntil(
          () =>
            taskMove(plan.tasks, state.tasks) !== "wait" || state.item.tag !== "running" || state.unfinishable !== null,
          left(),
        );
    }
  }
}

/** Ends the item when a run found that no other run may follow. */
async function endUnfinishable(run: ItemRun): Promise<void> {
  if (run.state.unfinishable === null) return;
  await run.cancelTasks("unfinishable");
  await run.joinRuns();
  await run.running();
  await run.stop(run.state.unfinishable);
}

/** The stage has failed, whatever its runs still answer. It goes on only when they have closed, so nothing works on. */
async function timeOver(run: ItemRun): Promise<false> {
  await run.endRuns(TIME_OVER);
  await run.joinRuns();
  await run.running();
  // What a run saw counts, also when it says so late.
  await endUnfinishable(run);
  await run.cancelTasks(TIME_OVER);
  const [task] = run.taskStates();
  if (task) await run.stage({ type: "task_failed_after_retries", assignmentId: task.assignmentId });
  return false;
}

async function startTask(run: ItemRun, plan: TaskPlan, runtime: StageRuntime): Promise<void> {
  const { state } = run;
  const { taskId, provider, profileId, roleMode, humanSetup } = plan;
  if (state.tasks[taskId]?.tag === "pending") await run.task(taskId, { type: "deps_satisfied" });
  const task = state.tasks[taskId];
  if (task?.tag !== "ready") return;
  const { projectId, itemId, traversalId } = runtime;
  /** Asks for the setup step while the task owes it. */
  const settleSetup = async (runId: RunId): Promise<void> => {
    if (humanSetup === undefined || !run.owesSetup(taskId)) return;
    await run.requestSetup({
      scope: { projectId, itemId, traversalId, assignmentId: taskId, runId },
      assignmentId: taskId,
      commandId: newCommandId(),
      origin: humanSetup,
    });
  };
  // A run that outlived the wait goes on; otherwise a new one succeeds it.
  if (task.runId !== null && state.runs[task.runId] !== undefined) {
    // The task stays ready meanwhile, so the end of its run cannot finish it.
    if (run.owesSetup(taskId)) return settleSetup(task.runId);
    await run.task(taskId, { type: "run_started", runId: task.runId });
    return;
  }
  const revoked = state.revokedRuns[taskId];
  const predecessor =
    task.runId !== null
      ? { runId: task.runId, reason: "resume" }
      : revoked !== undefined
        ? { runId: revoked, reason: "revoke" }
        : undefined;
  const runId = `run_${uuid4()}` as RunId;
  state.effectSeq += 1;
  const child = await startChild("session.RunWorkflow.v1", {
    workflowId: `run/${runId}`,
    parentClosePolicy: ParentClosePolicy.REQUEST_CANCEL,
    args: [
      {
        projectId,
        itemId,
        traversalId,
        assignmentId: taskId,
        runId,
        provider,
        profileId,
        roleMode,
        purpose: "standard",
        stageRuntime: runtime,
        ...(predecessor === undefined ? {} : { predecessor }),
      },
    ],
  });
  state.runs[runId] = taskId;
  await run.task(taskId, { type: "run_started", runId });
  try {
    await settleSetup(runId);
  } finally {
    // Only now: a run that ended meanwhile must not finish its task before the wait it needs has begun.
    run.follow(runId, child.result());
  }
}
