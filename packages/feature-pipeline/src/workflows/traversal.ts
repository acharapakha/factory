// One pass of the item through one stage: select the runtime, run the tasks, resolve the gates, route.

import type { Id, Scope, StageRuntime } from "@acharapakha/factory-contracts";
import { reconcileBackoffMs } from "@acharapakha/factory-domain-effects";
import type { StageState, ValidWorkType } from "@acharapakha/factory-domain-work";
import type { AssignmentId, RunId } from "@acharapakha/factory-kernel";
import { ApplicationFailure, ParentClosePolicy, uuid4 } from "@temporalio/workflow";
import { type GateExit, type NextStage, nextStage, startable, taskMove } from "./decisions.ts";
import { startChild } from "./generated/calls.ts";
import { type ItemRun, newCommandId } from "./item-run.ts";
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
  state.earlyClosures = [];
  state.approval = null;
  state.operation = null;
  state.stage = {
    tag: "pending",
    traversal: { itemId, stageId, traversalSeq: state.traversalSeq },
    fanOut: plan.fanOut ?? false,
    previousRuntimeDigest: state.previousRuntime,
  };
  await run.stage({ type: "stage_entered" });

  let exit: GateExit | "revoked" = "revoked";
  for (let revision = 0; exit === "revoked"; revision += 1) {
    const { runtime, tag } = await selectRuntime(run, scope, revision);
    if (tag === "planning") {
      await run.stage({ type: "plan_accepted", taskIds: plan.tasks.map(({ taskId }) => taskId) });
    }
    const tasks = await runTasks(run, plan, runtime);
    if (tasks === "revoked") continue;
    exit =
      tasks === "done" && plan.ship !== undefined
        ? await ship(run, scope, plan.ship, () => takeRevocations(run))
        : { result: "clean" };
  }
  const exited = await run.stage({
    type: "all_gates_resolved",
    findings: "findingId" in exit ? [exit.findingId] : [],
  });
  if (exited.tag !== "exited") throw ApplicationFailure.nonRetryable("the stage did not exit", "invalid_transition");
  return nextStage(def, exited, exit, state.edgeCounters);
}

/** Selects the runtime for the stage; parks the item while there is none it may use. */
async function selectRuntime(
  run: ItemRun,
  scope: Scope & { readonly itemId: StageRuntime["itemId"]; readonly traversalId: Id },
  selectionRevision: number,
): Promise<{ readonly runtime: StageRuntime; readonly tag: StageState["tag"] }> {
  const { state } = run;
  const { itemManifestRef } = state;
  if (itemManifestRef === null) throw ApplicationFailure.nonRetryable("the item has no manifest", "invalid_request");
  const { projectId, itemId, traversalId } = scope;
  let parked = false;
  for (let misses = 0; ; misses += 1) {
    if (!parked) await run.running();
    // Any revocation so far is one the selection below already sees.
    state.revocations = [];
    const settings = await run.during(run.call.snapshotSettings({ scope, applyPoint: "next_stage" }));
    const selected = await run.during(
      run.call.resolveRuntime({ projectId, itemId, traversalId, itemManifestRef, boundary: "stage" }),
    );
    if (state.revocations.length > 0) continue;
    if (selected.variant === "parked" && selected.reason === "runtime_revoked") {
      if (!parked) {
        await run.running();
        await run.stage({ type: "runtime_unavailable" });
        parked = true;
      }
      await run.waitUntil(() => false, reconcileBackoffMs(misses));
      continue;
    }
    if (parked) {
      await run.item({ type: "runtime_available" });
      await run.stage({ type: "runtime_available" });
      parked = false;
    }
    if (selected.variant === "parked") {
      await run.running();
      await run.item({ type: "migration_required" });
      continue;
    }
    const { runtimeManifestRef } = selected;
    const evidence = Object.hasOwn(state.compatibilityEvidence, runtimeManifestRef)
      ? state.compatibilityEvidence[runtimeManifestRef]
      : undefined;
    if (evidence === undefined) return run.stop("runtime_compatibility_unproven");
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
      compatibilityEvidenceRef: evidence,
    };
    return { runtime, tag };
  }
}

/** Runs the tasks in dependency order until all are done, one failed, or the runtime was revoked. */
async function runTasks(run: ItemRun, plan: StagePlan, runtime: StageRuntime): Promise<"done" | "failed" | "revoked"> {
  const { state } = run;
  for (;;) {
    await run.running();
    if (await takeRevocations(run)) return "revoked";
    switch (taskMove(plan.tasks, state.tasks)) {
      case "failed": {
        const failed = run.taskStates().find((task) => task.tag === "failed");
        if (failed) await run.cancelTasks(failed.assignmentId);
        await run.joinRuns();
        if (failed) await run.stage({ type: "task_failed_after_retries", assignmentId: failed.assignmentId });
        return "failed";
      }
      case "done":
        await run.joinRuns();
        await run.stage({ type: "all_tasks_done" });
        return "done";
      case "start":
        for (const task of startable(plan.tasks, state.tasks)) await startTask(run, task, runtime);
        break;
      case "wait":
        await run.waitUntil(
          () =>
            taskMove(plan.tasks, state.tasks) !== "wait" ||
            state.revocations.length > 0 ||
            state.item.tag !== "running",
        );
    }
  }
}

async function startTask(run: ItemRun, plan: TaskPlan, runtime: StageRuntime): Promise<void> {
  const { state } = run;
  const { taskId, provider, profileId, humanSetup } = plan;
  if (state.tasks[taskId]?.tag === "pending") await run.task(taskId, { type: "deps_satisfied" });
  const task = state.tasks[taskId];
  if (task?.tag !== "ready") return;
  // A run that outlived the wait goes on; otherwise a new one succeeds it.
  if (task.runId !== null && state.runs[task.runId] !== undefined) {
    await run.task(taskId, { type: "run_started", runId: task.runId });
    return;
  }
  const { projectId, itemId, traversalId } = runtime;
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
        stageRuntime: runtime,
        ...(predecessor === undefined ? {} : { predecessor }),
      },
    ],
  });
  state.runs[runId] = taskId;
  await run.task(taskId, { type: "run_started", runId });
  run.follow(runId, child.result());
  if (humanSetup === undefined || predecessor !== undefined) return;
  const step = await run.during(
    run.call.requestHumanStep({
      scope: { projectId, itemId, traversalId, assignmentId: taskId, runId },
      assignmentId: taskId,
      commandId: newCommandId(),
      origin: humanSetup,
    }),
  );
  if ("refused" in step) state.lastRefusal = step;
  else await run.openHumanStep(step.stepId, taskId);
}

/**
 * Takes the revocations received so far. When one affects the stage's runtime, its runs are fenced before they
 * are cancelled and joined, unfinished tasks go back to the start, and the stage selects a runtime again.
 */
async function takeRevocations(run: ItemRun): Promise<boolean> {
  const { state } = run;
  for (let revoked = state.revocations.shift(); revoked !== undefined; revoked = state.revocations.shift()) {
    const { tag } = await run.stage({ type: "runtime_revoked", digests: revoked.affectedManifestRefs });
    if (tag !== "resolving_runtime") continue;
    state.approval = null;
    state.operation = null;
    for (const [runId] of run.openRuns()) await run.fenceRun(runId, revoked.revocationId);
    const owed: [AssignmentId, RunId][] = [];
    for (const task of run.taskStates())
      if ("runId" in task && task.runId !== null) owed.push([task.assignmentId, task.runId]);
    await run.cancelTasks(revoked.revocationId);
    await run.joinRuns();
    for (const task of run.taskStates()) {
      if (task.tag === "cancelled")
        state.tasks[task.assignmentId] = { tag: "pending", assignmentId: task.assignmentId };
    }
    for (const [taskId, runId] of owed) state.revokedRuns[taskId] = runId;
    return true;
  }
  return false;
}
