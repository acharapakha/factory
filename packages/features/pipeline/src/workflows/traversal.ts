// One pass of the item through one stage: select the runtime, run the tasks, resolve the gates, route.

import type {
  DelegationNext,
  Id,
  IndexedDelegationNext,
  ResolutionScope,
  RunStart,
  Scope,
  StageRuntime,
  StageTurnRequest,
  UntrustedReproduction,
} from "@acharapakha/factory-contracts";
import type { AssignmentId, RunId } from "@acharapakha/factory-contracts/kernel";
import { reconcileBackoffMs } from "@acharapakha/factory-domain/effects";
import type { StageState, ValidWorkType } from "@acharapakha/factory-domain/work";
import {
  ActivityFailure,
  ApplicationFailure,
  CancellationScope,
  ParentClosePolicy,
  patched,
  sleep,
  uuid4,
} from "@temporalio/workflow";
import { type GateExit, isOver, type NextStage, nextStage, ships, startable, taskMove } from "./decisions.ts";
import { startChild } from "./generated/calls.ts";
import { failureOf, orNull, RUNTIME_REVOKED } from "./io.ts";
import { ItemEnded, type ItemRun, newCommandId, RuntimeRevoked, reasonOf } from "./item-run.ts";
import { reported } from "./reasons.ts";
import { recordedNo, ship } from "./ship-stage.ts";
import type { Approval, StagePlan, TaskPlan } from "./types.ts";

/** Shared by the original writer, every helper and the closing runs. An explicit stage limit wins. */
const IMPLEMENT_LIMIT_MS = 4 * 60 * 60_000;
/** What a question to the owner leaves of the time limit for the work that follows: a quarter, and at most an hour. */
const askUntil = (until: number, limitMs: number) => until - Math.min(60 * 60_000, limitMs / 4);

export async function traverse(run: ItemRun, def: ValidWorkType): Promise<NextStage> {
  const { state } = run;
  const { projectId, itemId, nextStageId: stageId } = state;
  const plan = state.stagePlans[stageId];
  if (plan === undefined) throw ApplicationFailure.nonRetryable(`stage ${stageId} has no plan`, "invalid_request");
  const deferred = ships(plan) && plan.tasks.length === 0 && patched("delivery-turn-after-approval");
  const prefix = deferred ? "trv_after_approval_" : "trv_";
  const scope = { projectId, itemId, traversalId: `${prefix}${uuid4()}` };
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
  run.reviewReturn = state.stage?.traversal.stageId === "review" ? "available" : null;
  state.stage = {
    tag: "pending",
    traversal: { itemId, stageId, traversalSeq: state.traversalSeq },
    fanOut: plan.fanOut ?? false,
    previousRuntimeDigest: state.previousRuntime,
  };
  // Keep the UUID sequence of recorded traversals. New taskless deliveries claim with each approval ID.
  const claimId = uuid4();
  let claim = deferred ? null : { ...scope, claimId };
  const deliveryTurn = deferred
    ? (approval: Approval) => takeTurn(run, { ...scope, claimId: approval.approvalId }, approval)
    : undefined;
  await run.enterStage({
    stageId,
    traversalId: scope.traversalId,
    turnKind: ships(plan) ? "delivery" : "agent",
  });
  await run.stage({ type: "stage_entered" });

  let exit: GateExit | null = null;
  let trigger: ResolutionScope["trigger"] = { variant: "stage_entered" };
  const limit: Limit = {};
  const reviewed = def.definition.edges.some(
    ({ from, onOutcome, to }) =>
      from === stageId && onOutcome === "passed" && to.variant === "stage" && to.stageId === "review",
  );
  run.givenUp = null;
  run.helperPass.begin();
  while (exit === null) {
    try {
      // After a revocation: its runs have to be gone, and what they left unfinished starts again.
      await run.joinRuns();
      const { runtime, tag, helpersOn } = await selectRuntime(run, scope, trigger);
      // Without a review no writer gets the tool, so its stage must not get the time limit either.
      const helpersEnabled = helpersOn && reviewed;
      if (tag === "planning") {
        await run.stage({ type: "plan_accepted", taskIds: plan.tasks.map(({ taskId }) => taskId) });
      }
      if (claim) {
        await takeTurn(run, claim);
        claim = null;
        if (plan.timeLimitMs !== undefined) {
          limit.until = Date.now() + plan.timeLimitMs;
          limit.askUntil = askUntil(limit.until, plan.timeLimitMs);
        }
      }
      // Keep the marker for timed writers even when helpers are off. A replacement can enable helpers after the grant.
      if (stageId === "implement" && plan.tasks.length === 1 && (limit.until !== undefined || helpersEnabled)) {
        limit.delegation = patched("ordered-helpers") && helpersEnabled ? "writing" : "off";
        if (limit.delegation === "writing") run.helperPass.select(() => patched("parallel-helpers-v1"));
        if (limit.delegation === "writing" && limit.until === undefined) {
          limit.until = Date.now() + IMPLEMENT_LIMIT_MS;
          limit.askUntil = askUntil(limit.until, IMPLEMENT_LIMIT_MS);
        }
      }
      for (const { tag, assignmentId } of run.taskStates()) {
        // Even a finished review belongs to the revoked runtime.
        if (tag === "cancelled" || (stageId === "review" && (tag === "done" || tag === "failed")))
          state.tasks[assignmentId] = { tag: "pending", assignmentId };
      }
      exit = await passThrough(run, def, plan, scope, runtime, limit, deliveryTurn);
    } catch (error) {
      state.awaitedEvidence = null;
      if (!(error instanceof RuntimeRevoked)) throw error;
      // A paused writer may already have published a plan before the first handover.
      if (
        limit.delegation === "split" ||
        (limit.delegation === "writing" && run.taskStates().some((task) => task.tag === "done"))
      ) {
        await run.settle(() => isOver(state.item) || (state.item.tag === "running" && !run.openRuns().length));
        if (isOver(state.item)) throw new ItemEnded();
        return run.stop(state.unfinishable ?? "runtime_revoked");
      }
      trigger = error.trigger;
    }
  }
  const exited = await run.stage({
    type: "all_gates_resolved",
    findings: "findingId" in exit ? [exit.findingId] : [],
  });
  if (exited.tag !== "exited") throw ApplicationFailure.nonRetryable("the stage did not exit", "invalid_transition");
  state.closedTraversalId = scope.traversalId;
  const next = nextStage(def, exited, exit, state.edgeCounters);
  if (next.to === "stage" && "evidence" in exit && exit.evidence?.outputs.length) {
    await run.running();
    await run.recordOutputs(exit.evidence);
    state.committedOutputs = exit.evidence.outputs.map((o) => o.outputId);
  }
  return next;
}

/** A revocation can interrupt a poll. Ask again with the same claim in case it already succeeded. */
async function takeTurn(run: ItemRun, claim: StageTurnRequest, approval?: Approval): Promise<boolean> {
  const lost = () =>
    approval !== undefined &&
    (run.state.approval?.approvalId !== approval.approvalId ||
      run.state.approval.scopeDigest !== approval.scopeDigest ||
      run.state.approval.state !== "approved");
  const hour = 60 * 60_000;
  const hourlyAt = Date.now() + 24 * hour;
  const promptUntil = Date.now() + 2 * hour;
  for (let misses = 0; ; misses += 1) {
    await run.running();
    if (lost()) return false;
    const started = Date.now();
    const turn = await run.during(run.call.takeTurn(claim));
    // A lost withdrawal signal otherwise looks like a busy queue forever. It can race a grant too.
    if (approval) {
      if (lost()) return false;
      const denied = await recordedNo(run, claim, approval.approvalId);
      if (denied || lost()) return false;
    }
    if (turn === "granted") return true;
    // An approved delivery needs a prompt handoff. A wait of days must leave room in the workflow history.
    const slow = Date.now() < hourlyAt ? reconcileBackoffMs(misses) : hour;
    const wait = approval && Date.now() < promptUntil ? Math.max(1, started + 30_000 - Date.now()) : slow;
    await run.waitUntil(() => run.state.item.tag !== "running" || lost(), wait);
  }
}

/** The stage from its runtime to its gates; a revocation throws `RuntimeRevoked` out of any wait in it. */
async function passThrough(
  run: ItemRun,
  def: ValidWorkType,
  plan: StagePlan,
  scope: Parameters<typeof selectRuntime>[1],
  runtime: StageRuntime,
  limit: Limit,
  deliveryTurn?: (approval: Approval) => Promise<boolean>,
): Promise<GateExit> {
  if (!(await runTasksInTime(run, plan, runtime, limit))) return { result: "clean" };
  const exit: GateExit = ships(plan) ? await ship(run, def, scope, deliveryTurn) : { result: "clean" };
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
  let untrustedReproduction: UntrustedReproduction | undefined;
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
      ...(untrustedReproduction && { untrustedReproduction }),
    });
    const assessment = await (shipped ? run.finish(call) : run.during(call));
    state.awaitedEvidence = assessment.variant === "pending" ? assessment.evidenceRef : null;
    switch (assessment.variant) {
      case "passed":
        return { ...exit, evidence: assessment.evidence };
      case "pending":
        if (state.workDefinition.typeId === "bug") {
          const { reproduction } = assessment;
          if (!reproduction || untrustedReproduction || state.nextStageId !== "reproduce")
            return { result: "escalated", findingId: assessment.evidenceRef, reason: "invalid_bug_result" };
          await run.running();
          // It runs on the host without a run of its own, so the item must not close before it is over.
          untrustedReproduction = (await run.finish(orNull(run.call.reproduce(reproduction)))) ?? {
            resultDigest: reproduction.resultDigest,
            outcome: { variant: "refused", reason: "unavailable" },
          };
        } else if (state.workDefinition.typeId === "research") {
          // The relay can give up on the signal after the owner has already answered.
          await run.waitUntil(() => run.directionVisit === traversalId, 10 * 60_000);
          run.directionVisit = null;
        } else await (shipped ? run.settle : run.waitUntil).call(run, () => false, reconcileBackoffMs(misses));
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
): Promise<{ readonly runtime: StageRuntime; readonly tag: StageState["tag"]; readonly helpersOn: boolean }> {
  const { state } = run;
  const { itemManifestRef } = state;
  if (itemManifestRef === null) throw ApplicationFailure.nonRetryable("the item has no manifest", "invalid_request");
  const { projectId, itemId, traversalId } = scope;
  let trigger = cause;
  for (let misses = 0; ; misses += 1) {
    const parked = state.stage?.tag === "blocked_runtime";
    if (!parked) await run.running();
    const settings = await run.during(run.call.snapshotSettings({ scope, applyPoint: "next_stage" }));
    const selected = await run
      .during(run.call.resolveRuntime({ projectId, itemId, traversalId, itemManifestRef, trigger }))
      .catch(async (error: unknown) => {
        if (failureOf(error) !== RUNTIME_REVOKED) throw error;
        // The item's release is gone, and the factory has no way to another. What the owner said last stays in the reason.
        await run.resumed();
        const denied = await recordedNo(run, scope);
        const said = denied && (denied.sentBack === true ? "sent_back" : "rejected");
        return run.stop(said ? `${RUNTIME_REVOKED}:${said}` : RUNTIME_REVOKED);
      });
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
    return { runtime, tag, helpersOn: selected.helpers === true };
  }
}

/** The grant starts the clock. A revocation doesn't move it. */
interface Limit {
  until?: number;
  /** When a question to the owner has to end. */
  askUntil?: number;
  delegation?: "off" | "writing" | "split";
  /** Ordered histories share a single alarm. */
  told?: true;
}

/** How long after its limit a stage may still be busy with a job, before its runs are told to end all the same. */
const LATE_MS = 60_000;

/** `runTasks`, and an end for its runs that no job holds up: one can wait for storage as long as that is away. */
async function runTasksInTime(run: ItemRun, plan: StagePlan, runtime: StageRuntime, limit: Limit): Promise<boolean> {
  if (limit.until === undefined) return runTasks(run, plan, runtime, limit);
  const late = Math.max(1, limit.until + LATE_MS - Date.now());
  const alarm = new CancellationScope();
  alarm
    .run(async () => {
      await sleep(late);
      // A stage that was given up for another reason may hang on that job, too, before it tells them.
      if ((!run.helperPass.indexed && limit.told) || !run.openRuns().length) return;
      limit.told = true;
      await run.tellRuns(run.givenUp ?? "stage_time_over");
    })
    .catch(() => {});
  try {
    return await runTasks(run, plan, runtime, limit);
  } finally {
    alarm.cancel();
  }
}

/** Runs the tasks in dependency order until all are done, or false once one failed or the stage was given up. */
async function runTasks(run: ItemRun, plan: StagePlan, runtime: StageRuntime, limit: Limit): Promise<boolean> {
  const { state } = run;
  const move = () => taskMove(plan.tasks, state.tasks, state.stoppedRuns);
  const left = () => (limit.until === undefined ? undefined : limit.until - Date.now());
  for (;;) {
    // A pause holds up what comes next, but not the end of the stage.
    await run.waitUntil(() => state.item.tag === "running" || run.givenUp !== null, left());
    if ((left() ?? 1) <= 0) run.givenUp ??= "stage_time_over";
    if (run.givenUp !== null) {
      limit.told = true;
      await run.endRuns(run.givenUp);
      // A run that had completed before the cancel reached it was in time, and its result counts like any other.
      if (move() !== "done") {
        const [first] = run.taskStates();
        return fail(run, run.givenUp, first?.assignmentId);
      }
      await run.running();
    }
    await endUnfinishable(run);
    switch (move()) {
      case "failed": {
        const failed = run.taskStates().find((task) => task.tag === "failed");
        return fail(run, failed?.assignmentId ?? "unfinishable", failed?.assignmentId);
      }
      case "done":
        await run.joinRuns();
        await endUnfinishable(run);
        if (limit.delegation === "writing" && limit.until !== undefined && plan.tasks[0]) {
          const advance = run.helperPass.indexed ? indexed : delegated;
          if (!(await advance(run, plan.tasks[0], runtime, limit, limit.until))) return false;
        }
        await run.stage({ type: "all_tasks_done" });
        return true;
      case "start":
        for (const task of startable(plan.tasks, state.tasks, state.stoppedRuns)) {
          await startTask(run, task, runtime, limit);
          // Check the inbox and deadline again between starts whenever a replacement is possible.
          if (plan.tasks.some((t) => t.role !== undefined)) break;
        }
        break;
      case "wait":
        await run.waitUntil(
          () =>
            move() !== "wait" || state.item.tag !== "running" || state.unfinishable !== null || run.givenUp !== null,
          left(),
        );
    }
  }
}

/** A single writer can hand back a plan instead of finishing the stage. Each new child starts
 * only after its predecessor has closed, its leases are released and its result is recorded. */
async function delegated(
  run: ItemRun,
  writer: TaskPlan,
  runtime: StageRuntime,
  limit: Limit,
  until: number,
): Promise<boolean> {
  const { state } = run;
  const { projectId, itemId, traversalId } = runtime;
  const { taskId: assignmentId, roleMode } = writer;
  if (!run.lastRunId) throw ApplicationFailure.nonRetryable("Missing writer", "invalid_transition");
  let writerRunId: RunId = run.lastRunId;
  let round = 0;
  let alone = false;
  for (;;) {
    const part = run.helperPass.endedParts.shift();
    const advance = run.call.advanceDelegation({
      projectId,
      itemId,
      traversalId,
      assignmentId,
      writerRunId,
      round,
      alone,
      helpers: state.helpers ?? 0,
      remainingMs: Math.max(0, until - Date.now()),
      ...(part && { part }),
    });
    // The first decision tells us whether a replacement would inherit a revoked plan.
    const next: DelegationNext = await (round === 0 ? run.outlast(advance) : run.during(advance));
    if (next.variant === "done") {
      if (round === 0) limit.delegation = "off";
      await run.waitUntil(() => true);
      return true;
    }
    limit.delegation = "split";
    if (alone || (next.variant === "helper" && next.index >= next.count))
      throw ApplicationFailure.nonRetryable("Unexpected delegation step", "invalid_transition");
    if (!part) {
      round++;
      if (next.variant === "helper") state.helpers = (state.helpers ?? 0) + next.count;
    }
    await run.waitUntil(() => state.item.tag === "running", until - Date.now());
    if (Date.now() >= until) return fail(run, "stage_time_over", assignmentId);

    delete limit.told;
    const { profileId } = next;
    const taskId = next.variant === "helper" ? (`helper-${writerRunId}-${next.index}` as AssignmentId) : assignmentId;
    state.tasks[taskId] = { tag: "pending", assignmentId: taskId };
    const delegation: RunStart["delegation"] =
      next.variant === "helper"
        ? { variant: "helper", parentRunId: writerRunId, partIndex: next.index }
        : { variant: next.variant, parentRunId: writerRunId };
    const runId = await startTask(
      run,
      { taskId, roleMode, provider: next.provider, profileId },
      runtime,
      limit,
      delegation,
    );
    if (!runId || runId === writerRunId)
      throw ApplicationFailure.nonRetryable("Missing next run", "invalid_transition");
    const helper = next.variant === "helper";
    const deadline = helper ? Math.min(until, Date.now() + next.timeLimitMs) : until;
    // The same backstop as the stage alarm if a job holds up the inbox.
    const alarm = new CancellationScope();
    if (helper && deadline < until)
      alarm
        .run(async () => {
          await sleep(Math.max(1, deadline + LATE_MS - Date.now()));
          if (!state.runs[runId] || limit.told) return;
          limit.told = true;
          await run.commandRun(runId, "cancel", { causeRef: "helper_time_over" });
        })
        .catch(() => {});
    try {
      await run.waitUntil(
        () => !state.runs[runId] || run.givenUp !== null || state.unfinishable !== null,
        deadline - Date.now(),
      );
    } finally {
      alarm.cancel();
    }
    await endUnfinishable(run);
    if (state.runs[runId] && !limit.told) {
      // Even an earlier helper timeout may still be draining when the stage alarm fires.
      limit.told = true;
      await run.commandRun(runId, "cancel", {
        causeRef: run.givenUp ?? (helper ? "helper_time_over" : "stage_time_over"),
      });
    }
    await run.joinRuns();
    await endUnfinishable(run);
    if (!helper) {
      if (state.tasks[assignmentId]?.tag !== "done") return fail(run, "unfinishable", assignmentId);
      writerRunId = runId;
      alone = next.variant === "alone";
    }
  }
}

/** Ends the item when a run found that no other run may follow, or didn't show that work may go on without it. */
async function endUnfinishable(run: ItemRun): Promise<void> {
  if (run.state.unfinishable === null) return;
  await run.cancelTasks("unfinishable");
  await run.joinRuns();
  await run.running();
  await run.stop(run.state.unfinishable);
}

/** The stage has failed. Its runs are ended and its steps withdrawn, and only what the runs then say lets the item go on. */
async function fail(run: ItemRun, cause: Id, assignmentId: AssignmentId | undefined): Promise<false> {
  await run.cancelTasks(cause);
  await run.joinRuns();
  await run.running();
  await endUnfinishable(run);
  if (assignmentId) await run.stage({ type: "task_failed_after_retries", assignmentId });
  return false;
}

async function startTask(
  run: ItemRun,
  plan: TaskPlan,
  runtime: StageRuntime,
  limit: Limit,
  delegation?: RunStart["delegation"],
  pinned?: RunId,
): Promise<RunId | undefined> {
  const { state } = run;
  const { taskId, roleMode, humanSetup } = plan;
  const failover = state.tasks[taskId]?.tag === "waiting_quota";
  if (failover) await run.task(taskId, { type: "failover_decided" });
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
    if (run.owesSetup(taskId)) await settleSetup(task.runId);
    else await run.task(taskId, { type: "run_started", runId: task.runId });
    return task.runId;
  }
  const revoked = delegation ? undefined : state.revokedRuns[taskId];
  const previous = task.runId ?? revoked;
  const predecessor =
    previous === undefined
      ? undefined
      : { runId: previous, reason: previous === revoked ? "revoke" : failover ? "failover" : "resume" };
  const runId = pinned ?? (`run_${uuid4()}` as RunId);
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
        provider: plan.provider,
        profileId: plan.profileId,
        role: plan.role,
        delegation,
        roleMode,
        purpose: "standard",
        stageRuntime: runtime,
        ...(limit.askUntil !== undefined && { askUntil: new Date(limit.askUntil).toISOString() }),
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
    run.follow(runId, child.result(), plan.role !== undefined, delegation);
  }
  return runId;
}

/** One inbox for the round, including while a previous batch is being recorded or combined. */
async function indexed(
  run: ItemRun,
  writer: TaskPlan,
  runtime: StageRuntime,
  limit: Limit,
  until: number,
): Promise<boolean> {
  const { state, helpers } = run;
  const { endedParts } = run.helperPass;
  const { projectId, itemId, traversalId } = runtime;
  const { taskId: assignmentId, roleMode } = writer;
  if (!run.lastRunId) throw ApplicationFailure.nonRetryable("Missing writer", "invalid_transition");
  let writerRunId: RunId = run.lastRunId;
  let round = 0;
  let after = 0;
  let alone = false;

  // A pause holds launches, never the clocks. Do not wait for a late sibling to acknowledge cancellation.
  const running = () => state.item.tag === "running";
  async function ready(done: () => boolean): Promise<boolean> {
    for (;;) {
      let wake = until;
      for (const helper of helpers.values())
        if (!helper.stop && helper.deadline) wake = Math.min(wake, helper.deadline);
      await run.waitUntil(() => state.unfinishable !== null || run.givenUp !== null || done(), wake - Date.now());
      if (state.unfinishable || Date.now() >= until || run.givenUp) return false;
      for (const [runId, helper] of helpers) {
        if (!helper.stop && helper.deadline && helper.deadline <= Date.now()) {
          await run.commandRun(runId, "cancel", { causeRef: "helper_time_over" });
        }
      }
      if (Date.now() < wake && done()) return true;
    }
  }
  const drain = () => fail(run, state.unfinishable ? "unfinishable" : (run.givenUp ?? "stage_time_over"), assignmentId);
  for (;;) {
    // A finished writer may need only its final recorded, even when the stage has no time left.
    if (!helpers.size && !endedParts.length) await run.running();
    else if (!(await ready(() => running() && endedParts.length > 0))) return drain();
    // Detach the entire batch before scheduling. Later inbox jobs append to the next batch.
    const batch = endedParts.length ? { after, parts: endedParts.splice(0) } : undefined;
    const scope = new CancellationScope();
    const call = scope.run(() =>
      run.call.advanceIndexed({
        projectId,
        itemId,
        traversalId,
        assignmentId,
        writerRunId,
        mode: "indexed",
        round,
        alone,
        helpers: state.helpers ?? 0,
        remainingMs: Math.max(0, until - Date.now()),
        ...(batch && { batch }),
      }),
    );
    let settled = false;
    const mark = () => {
      settled = true;
    };
    call.then(mark, mark);
    let next: IndexedDelegationNext;
    try {
      if (!batch) next = await run.outlast(call);
      else {
        if (!(await ready(() => settled))) return drain();
        next = await call;
      }
    } catch (error) {
      if (
        error instanceof ActivityFailure &&
        error.cause instanceof ApplicationFailure &&
        error.cause.type === "invalid_request"
      ) {
        const detail: unknown = error.cause.details?.[0];
        if (detail && typeof detail === "object" && "reason" in detail && typeof detail.reason === "string") {
          run.refuseComposition(detail.reason);
          await endUnfinishable(run);
        }
      }
      if (error instanceof ActivityFailure) {
        // The item ends here, but what the siblings leave behind decides which reason the owner reads.
        const cleanup = await run.cancelTasks("workflow_failed").then(
          () => undefined,
          (failure: Error) => failure,
        );
        await run.joinRuns();
        await endUnfinishable(run);
        if (cleanup)
          throw ApplicationFailure.create({
            message: `${reasonOf(error)}; ${cleanup.message}`,
            type: "cleanup_failed",
            nonRetryable: true,
            cause: error,
          });
      }
      throw error;
    } finally {
      if (!settled) scope.cancel();
    }
    if (next.variant === "helpers" && (next.width > 2 || helpers.size + next.starts.length > next.width))
      throw ApplicationFailure.nonRetryable("Unexpected helper width", "invalid_transition");
    if (next.variant === "done") {
      if (round === 0) limit.delegation = "off";
      await run.running();
      return true;
    }
    limit.delegation = "split";
    if (batch) after += batch.parts.length;
    else {
      round++;
      if (next.variant === "helpers") state.helpers = (state.helpers ?? 0) + next.count;
    }
    const { profileId, provider } = next;
    if (next.variant === "helpers") {
      for (const { index, runId } of next.starts) {
        if (!(await ready(running))) return drain();
        const taskId = `helper-${writerRunId}-${index}` as AssignmentId;
        state.tasks[taskId] = { tag: "pending", assignmentId: taskId };
        const deadline = Math.min(until, Date.now() + next.timeLimitMs);
        await startTask(
          run,
          { taskId, roleMode, provider, profileId },
          runtime,
          limit,
          { variant: "helper", parentRunId: writerRunId, partIndex: index },
          runId,
        );
        const helper = helpers.get(runId);
        if (!helper) throw ApplicationFailure.nonRetryable("Missing helper", "invalid_transition");
        helper.deadline = deadline;
        if (deadline < until) {
          helper.alarm = new CancellationScope();
          helper.alarm
            .run(async () => {
              await sleep(Math.max(1, deadline + LATE_MS - Date.now()));
              await run.commandRun(runId, "cancel", { causeRef: "helper_time_over" });
            })
            .catch(() => {});
        }
      }
      continue;
    }
    await run.joinRuns();
    if (!(await ready(running))) return drain();
    state.tasks[assignmentId] = { tag: "pending", assignmentId };
    const runId = await startTask(
      run,
      { taskId: assignmentId, roleMode, provider, profileId },
      runtime,
      limit,
      { variant: next.variant, parentRunId: writerRunId },
      next.variant === "closing" ? next.runId : undefined,
    );
    if (!runId) throw ApplicationFailure.nonRetryable("Missing writer", "invalid_transition");
    if (!(await ready(() => !state.runs[runId]))) {
      if (state.unfinishable || run.givenUp === "unfinishable") return drain();
      await run.endRuns("stage_time_over");
      await endUnfinishable(run);
    }
    if (run.state.tasks[assignmentId]?.tag !== "done") return fail(run, "unfinishable", assignmentId);
    writerRunId = runId;
    alone = next.variant === "alone";
    after = 0;
  }
}
