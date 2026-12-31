// One pass of the item through one stage: select the runtime, run the tasks, resolve the gates, route.

import type {
  DelegationNext,
  Id,
  ResolutionScope,
  RunStart,
  Scope,
  StageRequest,
  StageRuntime,
  StageTurnRequest,
  UntrustedReproduction,
} from "@acharapakha/factory-contracts";
import type { AssignmentId, RunId } from "@acharapakha/factory-contracts/kernel";
import { reconcileBackoffMs } from "@acharapakha/factory-domain/effects";
import { type StageState, secondReviewer, type ValidWorkType } from "@acharapakha/factory-domain/work";
import {
  ApplicationFailure,
  CancellationScope,
  ParentClosePolicy,
  patched,
  sleep,
  uuid4,
  workflowInfo,
} from "@temporalio/workflow";
import {
  type GateExit,
  isOver,
  type NextStage,
  nextStage,
  returnsToWriter,
  ships,
  startable,
  taskMove,
} from "./decisions.ts";
import { startChild } from "./generated/calls.ts";
import { failureOf, orNull, RUNTIME_REVOKED } from "./io.ts";
import { ItemEnded, type ItemRun, newCommandId, RuntimeRevoked } from "./item-run.ts";
import { reported } from "./reasons.ts";
import { itemEndEnabled, planReviewReturnsEnabled, unlimitedReturnsEnabled } from "./round-patch.ts";
import { type DeliveryPlace, finishPublication, recordedNo, ship } from "./ship-stage.ts";
import type { Approval, StagePlan, TaskPlan } from "./types.ts";

/** Shared by the original writer, every helper and the closing runs. An explicit stage limit wins. */
const IMPLEMENT_LIMIT_MS = 4 * 60 * 60_000;
/** What a question to the owner leaves of the time limit for the work that follows: a quarter, and at most an hour. */
const askUntil = (until: number, limitMs: number) => until - Math.min(60 * 60_000, limitMs / 4);

export async function traverse(run: ItemRun, def: ValidWorkType): Promise<NextStage> {
  const { state } = run;
  const { projectId, itemId, nextStageId: stageId } = state;
  let plan = state.stagePlans[stageId];
  if (plan === undefined) throw ApplicationFailure.nonRetryable(`stage ${stageId} has no plan`, "invalid_request");
  const deferred = ships(plan) && plan.tasks.length === 0;
  const prefix = deferred ? "trv_after_approval_" : "trv_";
  const earlierReview = stageId === "review" && state.secondLookAt;
  const traversalId = earlierReview ? `trv_second_look_${earlierReview}` : `${prefix}${uuid4()}`;
  const scope = { projectId, itemId, traversalId };
  const previous = state.stage?.traversal.stageId;
  const returnRoutes = def.definition.typeId === "research" ? run.correctionRoutes(def) : def;
  const returned = returnRoutes.definition.edges.some(
    (edge) =>
      edge.from === previous &&
      edge.to.variant === "stage" &&
      edge.to.stageId === stageId &&
      returnsToWriter(edge, state.stagePlans),
  );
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
  run.outsideMerged = false;
  run.reviewReturn = state.stage?.traversal.stageId === "review" && !state.secondLookAt ? "available" : null;
  state.stage = {
    tag: "pending",
    traversal: { itemId, stageId, traversalSeq: state.traversalSeq },
    fanOut: plan.fanOut ?? false,
    previousRuntimeDigest: state.previousRuntime,
  };
  // Taskless deliveries claim with each approval ID.
  const claimId = uuid4();
  let claim = deferred ? null : { ...scope, claimId };
  const place: DeliveryPlace = {
    released: false,
    async takeTurn(approval) {
      if (!deferred && !place.released) return true;
      return takeTurn(run, { ...scope, claimId: deferred ? approval.approvalId : claimId }, approval);
    },
  };
  await run.enterStage(
    {
      stageId,
      traversalId: scope.traversalId,
      turnKind: ships(plan) ? "delivery" : "agent",
    },
    returned,
  );
  await run.stage({ type: "stage_entered" });

  let exit: GateExit | null = null;
  let trigger: ResolutionScope["trigger"] = { variant: "stage_entered" };
  const limit: Limit = {};
  const reviewed = def.definition.edges.some(
    ({ from, onOutcome, to }) =>
      from === stageId && onOutcome === "passed" && to.variant === "stage" && to.stageId === "review",
  );
  run.givenUp = null;
  while (exit === null) {
    try {
      // After a revocation: its runs have to be gone, and what they left unfinished starts again.
      await run.joinRuns();
      const { runtime, tag, helpersOn, bigChange, reviewTask } = await selectRuntime(run, scope, trigger);
      const reviewer: TaskPlan | undefined = plan.tasks[0];
      if (
        stageId === "review" &&
        !earlierReview &&
        reviewer &&
        plan.tasks.length === 1 &&
        reviewTask &&
        patched("review-judgement")
      ) {
        const second = secondReviewer(reviewer.taskId) as AssignmentId;
        if (reviewTask === "mechanical") {
          plan = { ...plan, tasks: [] };
          state.tasks = {};
        } else if (reviewTask === "design") {
          plan = { ...plan, tasks: [{ ...reviewer, taskId: second }] };
          state.tasks = { [second]: { tag: "pending", assignmentId: second } };
        }
      } else if (stageId === "review" && !earlierReview && bigChange && reviewer && plan.tasks.length === 1) {
        const second = secondReviewer(reviewer.taskId) as AssignmentId;
        plan = { ...plan, tasks: [reviewer, { ...reviewer, taskId: second }] };
        state.tasks[second] = { tag: "pending", assignmentId: second };
      }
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
      if (stageId === "implement" && plan.tasks.length === 1 && (limit.until !== undefined || helpersEnabled)) {
        limit.delegation = helpersEnabled ? "writing" : "off";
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
      if (stageId === "review" && reviewTask === "mechanical" && !plan.tasks.length) {
        await run.stage({ type: "all_tasks_done" });
        exit = { result: "clean" };
      } else exit = await passThrough(run, def, plan, scope, runtime, limit, place);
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
  return routeStage(run, def, scope.traversalId, exit);
}

export async function resumePublication(
  run: ItemRun,
  def: ValidWorkType,
  traversalId: Id,
  operationKey: Id,
): Promise<NextStage> {
  const { state } = run;
  const { projectId, itemId } = state;
  await finishPublication(run, operationKey);
  state.shipPhase = "planning";
  const scope = { projectId, itemId, traversalId };
  const deferred = state.stagePlans[state.nextStageId]?.tasks.length === 0;
  const place: DeliveryPlace = {
    released: false,
    takeTurn: (approval) =>
      deferred || place.released
        ? takeTurn(run, { ...scope, claimId: approval.approvalId }, approval)
        : Promise.resolve(true),
  };
  return routeShip(run, def, scope, await ship(run, def, scope, place));
}

export async function routeShip(
  run: ItemRun,
  def: ValidWorkType,
  scope: Parameters<typeof ship>[2],
  exit: GateExit,
): Promise<NextStage> {
  return routeStage(run, def, scope.traversalId, exit.result === "shipped" ? await assess(run, scope, exit) : exit);
}

async function routeStage(run: ItemRun, def: ValidWorkType, traversalId: Id, exit: GateExit): Promise<NextStage> {
  const { state } = run;
  const findings = "findingId" in exit ? [exit.findingId] : [];
  const exited =
    state.stage?.tag === "exited"
      ? { ...state.stage, findings }
      : await run.stage({ type: "all_gates_resolved", findings });
  if (exited.tag !== "exited") throw ApplicationFailure.nonRetryable("the stage did not exit", "invalid_transition");
  state.stage = exited;
  state.closedTraversalId = traversalId;
  const routes = run.correctionRoutes(def);
  const nextFor = (result: GateExit) =>
    nextStage(
      routes,
      { ...exited, findings: "findingId" in result ? [result.findingId] : [] },
      result,
      state.edgeCounters,
      state.stagePlans,
    );
  let next = nextFor(exit);
  if (def.definition.typeId === "research" && next.to === "delivered" && planReviewReturnsEnabled()) {
    // At this boundary an approved report is pinned before the API can publish it.
    // Once the stage has exited, revocation cannot start a second review while it publishes.
    exit = await assess(
      run,
      { projectId: state.projectId, itemId: state.itemId, traversalId },
      { result: "clean" },
      "review",
    );
    if (exit.result === "clean" && exit.planApproved && exit.evidence) {
      await run.recordOutputs(exit.evidence);
      state.planPublicationTraversalId = traversalId;
      return { to: "plan_publication", counters: state.edgeCounters };
    }
    if (exit.result === "finding") {
      const { reason } = exit;
      if (reason === "plan_review_unavailable")
        return { to: "stage", stageId: "review", returnReason: reason, counters: state.edgeCounters };
      if (reason === "plan_reviewer_missing" || reason === "report_withheld")
        return { to: "stopped", replayFailure: !itemEndEnabled(), reason, counters: state.edgeCounters };
    }
    next = nextFor(exit);
  }
  if (state.merge && next.to === "stage" && itemEndEnabled()) {
    const reason = next.returnReason ?? "ship_unresolved";
    return { to: "stopped", reason, counters: state.edgeCounters, afterMerge: true };
  }
  const plan = state.stagePlans[exited.traversal.stageId];
  if (
    state.secondLookAt &&
    plan &&
    ships(plan) &&
    (exit.result !== "finding" || exit.kind !== "second_look") &&
    unlimitedReturnsEnabled()
  )
    delete state.secondLookAt;
  if (next.to === "stage" && "evidence" in exit && exit.evidence?.outputs.length) {
    await run.running();
    await run.recordOutputs(exit.evidence);
    state.committedOutputs = [
      ...new Set([...(state.committedOutputs ?? []), ...exit.evidence.outputs.map((o) => o.outputId)]),
    ];
  }
  return next;
}

/** Applies the owner's stored choice to the brief it was made from. A new brief would lose that choice. */
export async function resumeBrief(run: ItemRun, def: ValidWorkType, traversalId: Id): Promise<NextStage> {
  const { state } = run;
  const { projectId, itemId } = state;
  const exit = await assess(run, { projectId, itemId, traversalId }, { result: "clean" });
  const next = await routeStage(run, def, traversalId, exit);
  if (next.to === "stage") {
    delete state.chosenBriefTraversalId;
    state.resumeAt = next.stageId;
  }
  return next;
}

/** Poll the same approved report across runs. Only a matching receipt can deliver it. */
export async function resumePlanTickets(run: ItemRun, def: ValidWorkType, traversalId: Id): Promise<NextStage | null> {
  const { state } = run;
  const { projectId, itemId, edgeCounters: counters } = state;
  const exited = state.stage;
  if (exited?.tag !== "exited")
    throw ApplicationFailure.nonRetryable("The plan review did not exit", "invalid_transition");
  for (let delay = 60_000; ; delay = Math.min(delay * 2, 60 * 60_000)) {
    await run.running();
    const assessment = await run.during(
      orNull(
        run.call.assessStage({
          projectId,
          itemId,
          traversalId,
          stageId: "review",
          requestId: uuid4(),
          planCheck: "publication",
        }),
      ),
    );
    if (assessment && assessment.variant !== "pending") {
      state.awaitedEvidence = null;
      if (assessment.variant === "passed") return { to: "delivered", evidence: assessment.evidence, counters };
      if (assessment.variant === "finding" && assessment.reasonRef === "plan_ticket_list_invalid") {
        const { findingId } = assessment;
        return nextStage(
          run.correctionRoutes(def),
          { ...exited, findings: [findingId] },
          { result: "finding", findingId, kind: "local_fix", reason: "plan_ticket_list_invalid" },
          counters,
          state.stagePlans,
        );
      }
      const reason =
        assessment.variant === "finding" && assessment.reasonRef
          ? reported(assessment.reasonRef)
          : "plan_publication_refused";
      return { to: "stopped", replayFailure: !itemEndEnabled(), reason, counters };
    }
    if (assessment) state.awaitedEvidence = assessment.evidenceRef;
    // Keep at least one timer between polls even when the new run will also have a small history budget.
    await run.waitUntil(() => false, delay);
    const { historyLength, continueAsNewSuggested } = workflowInfo();
    if (historyLength >= state.historySoftLimit || continueAsNewSuggested) return null;
  }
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
  place: DeliveryPlace,
): Promise<GateExit> {
  if (!(await runTasksInTime(run, plan, runtime, limit))) {
    // The failed review leaves the verified investigation eligible for delivery.
    if (def.definition.typeId === "research" && run.state.nextStageId === "review")
      return assess(run, scope, { result: "clean" });
    return { result: "clean" };
  }
  const exit: GateExit = ships(plan) ? await ship(run, def, scope, place) : { result: "clean" };
  return exit.result === "clean" || exit.result === "shipped" ? assess(run, scope, exit) : exit;
}

/** Control's own check of a stage that would pass. Its evidence is what a delivery is recorded with. */
async function assess(
  run: ItemRun,
  { projectId, itemId, traversalId }: Parameters<typeof selectRuntime>[1],
  exit: Extract<GateExit, { result: "clean" | "shipped" }>,
  planCheck?: StageRequest["planCheck"],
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
      ...(planCheck && { planCheck }),
      ...(untrustedReproduction && { untrustedReproduction }),
    });
    const assessment = await (shipped ? run.finish(call) : run.during(call));
    state.awaitedEvidence = assessment.variant === "pending" ? assessment.evidenceRef : null;
    switch (assessment.variant) {
      case "passed":
        return { ...exit, evidence: assessment.evidence, ...(assessment.planApproved && { planApproved: true }) };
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
): Promise<{
  readonly runtime: StageRuntime;
  readonly tag: StageState["tag"];
  readonly helpersOn: boolean;
  readonly bigChange: boolean;
  readonly reviewTask?: "design" | "correctness" | "mechanical";
}> {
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
    const plan = selected.planOfReview;
    const reviewTask = plan?.kind === "mechanical" ? "mechanical" : plan?.only;
    return {
      runtime,
      tag,
      helpersOn: selected.helpers === true,
      bigChange: selected.bigChange === true,
      ...(reviewTask && { reviewTask }),
    };
  }
}

/** The grant starts the clock. A revocation doesn't move it. */
interface Limit {
  until?: number;
  /** When a question to the owner has to end. */
  askUntil?: number;
  delegation?: "off" | "writing" | "split";
  /** The current runs have already been told to end. */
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
      if (limit.told || !run.openRuns().length) return;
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
          if (!(await delegated(run, plan.tasks[0], runtime, limit, limit.until))) return false;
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
    const part = run.part;
    delete run.part;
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
    await startTask(run, { taskId, roleMode, provider: next.provider, profileId }, runtime, limit, delegation);
    const runId: RunId | undefined = run.lastRunId;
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
): Promise<void> {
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
    if (run.owesSetup(taskId)) return settleSetup(task.runId);
    await run.task(taskId, { type: "run_started", runId: task.runId });
    return;
  }
  const revoked = delegation ? undefined : state.revokedRuns[taskId];
  const previous = task.runId ?? revoked;
  const predecessor =
    previous === undefined
      ? undefined
      : { runId: previous, reason: previous === revoked ? "revoke" : failover ? "failover" : "resume" };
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
}
