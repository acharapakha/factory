// The item's stored transitions and stage checks on PostgreSQL. Run by packages/platform-db/tests/postgres.sh.
import { afterEach, describe, expect, it } from "bun:test";
import {
  type RunId,
  type TransitionRecordRequest,
  type UntrustedReproduction,
  validateChangeSummary,
  validateItemId,
  validateProjectId,
} from "@acharapakha/factory-contracts";
import { canonicalJson, digest, digestBytes } from "@acharapakha/factory-contracts/digest";
import { secondReviewer } from "@acharapakha/factory-domain/work";
import {
  acceptCommand,
  bindBatch,
  commitTurn,
  listStageTurns,
  REPAIR_SOURCE,
  type RelayTargets,
  readAdmission,
  readStageOutputs,
  readTogether,
  readWork,
  recordAdmission,
  recordDelegationDecision,
  recordReproduction,
  recordRunTransition,
  recordWorkInterval,
  relayOnce,
  stageDelegation,
  submitDirection,
  submitIntake,
} from "@acharapakha/factory-platform-db";
import {
  clean,
  closeLiveProjects,
  openOwner,
  openProject,
  sealResearch,
  startRun,
} from "@acharapakha/factory-platform-db/live-run";
import { aFence, aTurnCommit, testChannelRules, testRunRules } from "@acharapakha/factory-testkit";
import { type PipelineOptions, pipelineActivities, readInterruption, workflowTiming } from "../src/activities/index.ts";
import { Lab, shippedType, stage, task } from "./harness.ts";

async function setup(options: Partial<PipelineOptions> = {}) {
  const project = await openProject();
  const { context, actor, projectId } = project;
  const activities = pipelineActivities({
    context,
    producer: actor,
    servingBuild: "test",
    closeApprovals: async () => {},
    ...options,
  });
  const store = activities["pipeline.recordTransition.v1"];
  const request = (change: Partial<TransitionRecordRequest>): TransitionRecordRequest => {
    const itemId = "item-1";
    if (!validateItemId(itemId)) expect.unreachable();
    return {
      projectId,
      itemId,
      workflowId: `wi/${itemId}`,
      effectSeq: 1,
      fromState: "received",
      toState: "running",
      expectedRevision: 0,
      ...change,
    };
  };
  return {
    ...project,
    store,
    request,
    record: (change: Partial<TransitionRecordRequest>) => store(request(change)),
    startWait: activities["pipeline.startWait.v1"],
    endWait: activities["pipeline.endWait.v1"],
    take: activities["pipeline.takeTurn.v1"],
    advance: activities["pipeline.advanceDelegation.v1"],
    assess: activities["pipeline.assessStage.v1"],
  };
}
const root = { variant: "root", correlationId: "corr-1" } as const;
const final = (type: string) => ({ type, nonRetryable: true });

const command = (commandId: string, operationName: string, target: string) => ({
  commandId,
  operationName,
  target,
  preconditions: {},
  payload: {},
  originalSchemaId: `urn:factory:work:${operationName}:1`,
  causation: { variant: "root" as const, correlationId: commandId },
  servingBuild: "test",
});

async function split() {
  const { entry } = shippedType("ticket-with-review");
  const project = await setup({
    workTypes: [entry, shippedType("ticket-first").entry],
    joinLabels: testChannelRules.joinLabels,
  });
  const { context, projectId, asOwner, assess } = project;
  const baseRevision = "a".repeat(40);
  const scope = { item: "split", traversal: "split", writing: baseRevision };
  const planner = await startRun(project, "planner", scope);
  const { itemId } = planner;
  const stage = { stageId: "implement", traversalId: "traversal-split" };
  const visit = (workType: string) =>
    asOwner("update public.items_projection set work_type=$2,route=$3 where project_id=$1", [
      projectId,
      workType,
      JSON.stringify([stage]),
    ]);
  const ask = (requestId: string) => assess({ ...stage, itemId, projectId, requestId });
  const complete = async (
    { logicalTurn, fence, runId, content }: typeof planner,
    headRevision?: string,
    delegate = false,
  ) => {
    const input = { logicalTurn, fence };
    const batchId = `batch-${runId}`;
    const journalId = `journal-${digest(runId).slice(7)}`;
    await bindBatch(
      context,
      input,
      {
        logicalTurn,
        batchId,
        variant: "objective_only",
        objectiveRef: "objective",
        possiblySeen: false,
        refused: [],
      },
      testChannelRules,
      digest("objective"),
    );
    const plan = {
      requestHandle: "split",
      parts: [
        { objective: "Write a parser", paths: ["parser"] },
        { objective: "Use the parser", paths: ["cli"], dependsOn: [0] },
        { objective: "Write tests", paths: ["tests"] },
        { objective: "Read the docs", paths: ["docs"] },
      ],
    };
    const stagedRequests = delegate
      ? [(await stageDelegation(context, input, { plan, admissionRef: "yes" }, testChannelRules)).requestIdentity]
      : [];
    await commitTurn(
      context,
      aTurnCommit({
        ...input,
        checkpointId: `checkpoint-${runId}`,
        batchId,
        journalRef: journalId,
        stagedRequestIds: stagedRequests,
      }),
      {
        labels: clean,
        resultRef: journalId,
        ...(content.delegation && { report: { digest: digestBytes(Buffer.from(runId)), size: runId.length } }),
        completion: {
          ...input,
          variant: "completed",
          journalRef: journalId,
          journalDigest: digest(runId),
          usageRef: "usage",
          consumedDeliveryIds: [],
          stagedRequests,
          turnOutcome: "result",
          failureObservations: [],
          stopReason: "end",
          ...(headRevision && { wipCommit: headRevision }),
        },
        ...(headRevision && {
          summary: {
            repository: "repo",
            baseRevision,
            headRevision,
            truncated: false,
            files: [],
            diffRef: "diff",
            diffDigest: digest(headRevision),
            commitCount: 1,
            labels: clean,
          },
        }),
      },
      testChannelRules,
    );
    await asOwner(
      `update public.run_fences set run_state=jsonb_build_object('runId',run_id,'tag','completed'),terminal=true where run_id=$1`,
      [runId],
    );
    return journalId;
  };
  const replaceRuntime = async () => {
    // Today's release store refuses replacement. Model the new pin on the same traversal.
    await asOwner(
      "update public.assembly_results set request=jsonb_set(request,'{selectionRevision}','0') where run_id=$1",
      [planner.runId],
    );
    await asOwner("insert into public.runtime_releases values ($1,'r','m','{}','proof',now())", [projectId]);
    await asOwner("insert into public.item_manifests values ($1,$2,'manifest','a',sha256('a'),'r','{}')", [
      projectId,
      itemId,
    ]);
    await asOwner("insert into public.stage_runtime_pins values ($1,$2,$3,'pin',$4,now())", [
      projectId,
      itemId,
      stage.traversalId,
      JSON.stringify({ selectionRevision: 1, runtimeManifestRef: "runtime" }),
    ]);
  };
  return { project, entry, scope, planner, itemId, stage, visit, ask, complete, replaceRuntime };
}

const testBody = {
  path: "tests/sum.test.mjs",
  source: 'import { test } from "node:test"; test("sum", t => t.assert.strictEqual(1, 3));',
};
async function writtenResults(workType: "research" | "bug", title?: string) {
  const files = new Map<string, Buffer>();
  const project = await setup({ hostId: "fixture", readResult: async (hash) => files.get(hash) });
  const { context, asOwner, projectId, openAsClient, assess, record } = project;
  const owner = await openAsClient();
  const itemId = "item-brief";
  if (!validateItemId(itemId)) expect.unreachable();
  const sourceRevision = "a".repeat(40);
  const started = await submitIntake(
    owner,
    command("start", "SubmitIntake", "EX-1"),
    {
      connectorInstanceId: "tracker",
      sourceObjectId: "issue",
      ticket: { identifier: "EX-1", ...(title && { title }), objective: { text: "Read", labels: clean } },
      workType,
    },
    () => ({ ok: true, value: { itemId } }),
    () => expect.unreachable(),
  );
  if (!started.resultingRef) expect.unreachable();
  await recordAdmission(context, started.resultingRef.provenanceRef, {
    variant: "admitted",
    repository: "repo",
    baseRevision: sourceRevision,
  });
  const route: { stageId: string; traversalId: string }[] = [];
  const seal = async (
    kind: "brief" | "direction" | "report" | "triage" | "test",
    verdict = "bug",
    name: string = kind,
  ) => {
    const { runId } = await startRun(project, name, { item: "brief", traversal: kind, assignment: kind });
    const visit = {
      stageId: { brief: "brief", direction: "brief", report: "investigate", triage: "triage", test: "reproduce" }[kind],
      traversalId: `traversal-${kind}`,
    };
    if (name === kind) route.push(visit);
    await asOwner("update public.items_projection set work_type=$3,route=$2 where project_id=$1", [
      projectId,
      JSON.stringify(route),
      workType,
    ]);
    const body =
      kind === "triage"
        ? { verdict, severity: "low", finding: "The last entry was ignored" }
        : kind === "test"
          ? testBody
          : kind === "direction"
            ? { summary: "Read", direction: "Extend parser", reason: "The ticket already decides it." }
            : kind === "brief"
              ? { summary: "Read", questions: ["Why?"], directions: ["A", "B"] }
              : {
                  findings: "B",
                  references: [{ path: "notes", line: 1 }],
                  unverified: "None",
                  recommendations: "Keep",
                  followUps: "None",
                };
    const value = { kind, projectId, itemId, runId, sourceRevision, traversalId: visit.traversalId, body };
    const resultDigest = digest(value);
    const bytes = Buffer.from(canonicalJson(value));
    files.set(resultDigest, bytes);
    await sealResearch(project, { kind, itemId, runId, resultDigest, size: bytes.length });
    return { ...visit, resultDigest };
  };
  const judge = (stage: Awaited<ReturnType<typeof seal>>, untrustedReproduction?: UntrustedReproduction) =>
    assess({
      projectId,
      itemId,
      stageId: stage.stageId,
      traversalId: stage.traversalId,
      ...(untrustedReproduction && { untrustedReproduction }),
      requestId: crypto.randomUUID(),
    });
  const { context: verified } = await openOwner(project);
  return { files, seal, judge, owner: verified, context, itemId, record, sourceRevision, asOwner, projectId, assess };
}

describe("storage", () => {
  const labs: Lab[] = [];
  afterEach(async () => {
    try {
      for (const lab of labs.splice(0).reverse()) await lab.env.teardown();
    } finally {
      await closeLiveProjects();
    }
  });

  it("a shipment closed with its absence proof no longer holds the round", async () => {
    const { asOwner, context, projectId, request } = await setup();
    const { itemId } = request({});
    const traversalId = "ship-traversal";
    const proposal = { scope: { projectId, itemId, traversalId }, effectClass: "merge" };
    await asOwner("insert into public.operations values ($1,'ship','ship','digest',$2,'in_progress','digest','{}')", [
      projectId,
      JSON.stringify(proposal),
    ]);
    await asOwner(
      `insert into public.steps values
       ($1,'ship','merge',0,'{"action":"merge"}','{"tag":"reconciling","applied":"unknown"}')`,
      [projectId],
    );
    const outstanding = () => readTogether(context, (read) => read.roundShipment(itemId, traversalId));
    expect(await outstanding()).toMatchObject({ operationId: "ship", stepId: "merge", traversalId });
    await asOwner(
      `update public.operations set state='abandoned',body='{"plan":{"decisionRef":"absence"}}'
       where project_id=$1 and operation_id='ship'`,
      [projectId],
    );
    await asOwner(
      `update public.steps set receipt='{"tag":"abandoned","applied":"not_applied","decisionRef":"absence"}'
       where project_id=$1 and operation_id='ship'`,
      [projectId],
    );
    expect(await outstanding()).toBeNull();
  });

  // Why: a task can run its sink and then fail. A different end on retry makes the dispatch uncertain for good.
  it("a repeated workflow task records one dispatch and a conflict stays incomplete", async () => {
    const project = await openProject();
    const { projectId, context, asOwner } = project;
    const { itemId, assembly, fence, logicalTurn } = await startRun(project, "timed");
    const namespace = `proj-${projectId}`;
    const source = {
      namespace,
      workflowType: "session.RunWorkflow.v1",
      workflowId: `run/${fence.runId}`,
      parent: { namespace, workflowId: `wi/${itemId}` },
    };
    const dispatch = {
      projectId,
      itemId,
      traversalId: assembly.traversalId,
      fence,
      kind: "run_turn",
      logicalTurnSeq: logicalTurn.logicalTurnSeq,
      startMs: 10,
      endMs: 20,
    } as const;
    const writes = Array.from({ length: 4 }, () => Promise.withResolvers<void>());
    let next = 0;
    const { fn } = workflowTiming(context, namespace, (ctx, interval) => {
      const write = recordWorkInterval(ctx, interval);
      writes[next++]?.resolve(write);
      return write;
    }).timing.run;
    const rows = () =>
      asOwner("select incomplete from public.work_intervals where project_id=$1 and kind='run_turn'", [projectId]);
    fn(source, dispatch);
    fn(source, dispatch);
    await Promise.all(writes.slice(0, 2).map((w) => w.promise));
    expect(await rows()).toStrictEqual([{ incomplete: false }]);
    fn(source, { ...dispatch, endMs: 21 });
    fn(source, dispatch);
    await Promise.all(writes.map((w) => w.promise));
    expect(await rows()).toStrictEqual([{ incomplete: true }]);
  });

  // Why: the workflow repeats a record whose answer was lost. A second row would give it a wrong revision.
  it("a transition is stored once and its number is the answer", async () => {
    const { context, record, request, store, asOwner, projectId } = await setup();
    const [first, again] = await Promise.all([record({ causation: root }), record({ causation: root })]);
    expect([first.revision, again]).toStrictEqual([1, first]);
    const enteredStage = { stageId: "implement", traversalId: "trv-1" };
    const wait = "2030-01-01T00:00:00.000Z";
    const move = { fromState: "running", causation: root } as const;
    const second = await record({ ...move, effectSeq: 2, expectedRevision: 1, enteredStage, ciWaitUntil: wait });
    if (second.revision !== 2) expect.unreachable();
    const work = await readWork(context, "item-1");
    expect([work?.traversal?.stageId, work?.item?.ciWaitUntil]).toStrictEqual(["implement", wait]);
    await expect(record({ causation: { variant: "root", correlationId: "other" } })).rejects.toMatchObject(
      final("IDEMPOTENCY_CONFLICT"),
    );
    await expect(record({ effectSeq: 3, causation: root })).rejects.toMatchObject(final("stale_revision"));
    // It arrives late: the stage and the wait stored since would be lost.
    await expect(record({ ...move, effectSeq: 3, expectedRevision: 1 })).rejects.toMatchObject(final("stale_revision"));
    const { expectedRevision: _, ...unnumbered } = request({ ...move, effectSeq: 3 });
    await expect(store(unnumbered)).rejects.toMatchObject(final("invalid_request"));
    const facts = await asOwner("select count(*)::int as n from public.fact_feed where project_id=$1", [projectId]);
    expect(facts).toStrictEqual([{ n: 2 }]);
  });

  // A lost answer must recover the same claim. A stale poll must never take the following delivery.
  it("stage entry queues a turn and only its claimant can repeat the grant", async () => {
    const { context, projectId, record, request, take } = await setup();
    const { itemId } = request({});
    const enteredStage = { stageId: "write", traversalId: "pass-1", turnKind: "agent" } as const;
    const claim = { projectId, itemId, traversalId: enteredStage.traversalId, claimId: "one" };
    await record({ causation: root, enteredStage });
    expect(await take(claim)).toBe("granted");
    expect(await take({ ...claim, claimId: "two" })).toBe("waiting");
    expect(await take(claim)).toBe("granted");
    await record({
      causation: root,
      fromState: "running",
      expectedRevision: 1,
      effectSeq: 2,
      enteredStage: { stageId: "publish", traversalId: "pass-2", turnKind: "delivery" },
    });
    await expect(take(claim)).rejects.toMatchObject(final("stale_revision"));
    expect(await listStageTurns(context, "agent")).toStrictEqual([]);
    expect(await take({ ...claim, traversalId: "pass-2" })).toBe("granted");
    if ((await listStageTurns(context, "delivery"))[0]?.held !== true) expect.unreachable();
  });

  // A worker for another project must never give up a place or ask for one back.
  it("delivery waits belong to the worker's project", async () => {
    const { request, startWait, endWait } = await setup();
    const projectId = "other";
    if (!validateProjectId(projectId)) expect.unreachable();
    const stage = { projectId, itemId: request({}).itemId, traversalId: "pass" };
    await expect(startWait({ ...stage, publication: null })).rejects.toMatchObject(final("invalid_request"));
    await expect(endWait(stage)).rejects.toMatchObject(final("invalid_request"));
  });

  // A lost answer must be safe to repeat, and a late poll cannot resume a different traversal.
  it("a delivery can wait for the target branch and recover its place", async () => {
    const { projectId, record, request, startWait, endWait } = await setup();
    const stage = { projectId, itemId: request({}).itemId, traversalId: "pass" };
    await record({
      causation: root,
      enteredStage: { stageId: "publish", traversalId: stage.traversalId, turnKind: "delivery" },
    });
    expect(await startWait({ ...stage, publication: "absent" })).toStrictEqual({
      variant: "refused",
      reason: "cannot_wait",
    });
    const wait = { ...stage, publication: null };
    expect(await startWait(wait)).toStrictEqual({ variant: "waiting" });
    expect(await startWait(wait)).toStrictEqual({ variant: "waiting" });
    expect(await endWait(stage)).toStrictEqual({ status: "granted" });
    expect(await endWait(stage)).toStrictEqual({ status: "granted" });
    await expect(endWait({ ...stage, traversalId: "earlier" })).rejects.toMatchObject(final("stale_revision"));
  });

  // Cleanup still needs the waiting ticket, and a full project must make it wait for its place.
  it("one ticket waits beside the ticket taking the only place", async () => {
    const { context, projectId, openAsClient, record, request, startWait, endWait } = await setup();
    const owner = await openAsClient();
    const start = (itemId: string) =>
      submitIntake(
        owner,
        command(`start-${itemId}`, "SubmitIntake", itemId),
        {
          connectorInstanceId: "tracker",
          sourceObjectId: itemId,
          ticket: { identifier: itemId, objective: { text: "Title", labels: clean } },
          workType: "ticket-first",
        },
        () => ({ ok: true, value: { itemId } }),
        () => expect.unreachable(),
      );
    const stage = { projectId, itemId: request({}).itemId, traversalId: "pass" };
    if ((await start(stage.itemId)).disposition !== "applied") expect.unreachable();
    await record({
      causation: root,
      enteredStage: { stageId: "publish", traversalId: stage.traversalId, turnKind: "delivery" },
    });
    expect(await startWait({ ...stage, publication: null })).toStrictEqual({ variant: "waiting" });
    if ((await start("item-2")).disposition !== "applied") expect.unreachable();
    expect((await readAdmission(context)).activeItemIds).toStrictEqual([stage.itemId, "item-2"]);
    expect(await endWait(stage)).toStrictEqual({ status: "waiting" });
  });

  // Why: this decides which event ends a run. A stop taken for a cancel ends work that the owner only wanted to pause, and
  // a command that was refused or that is for other work must not end this one.
  it("only a stored command for this run or its own item interrupts it", async () => {
    const project = await setup();
    const { openAsClient, context, projectId } = project;
    const owner = await openAsClient();
    const name = "a".repeat(64);
    const itemId = `item-${name}`;
    await submitIntake(
      owner,
      command("start-1", "SubmitIntake", "EX-1"),
      {
        connectorInstanceId: "tracker",
        sourceObjectId: "id-1",
        ticket: { identifier: "EX-1", objective: { text: "Title", labels: clean } },
        workType: "ticket-first",
      },
      () => ({ ok: true, value: { itemId } }),
      () => ({ code: "invalid_request", recovery: { variant: "none" } }),
    );
    const { runId } = await startRun(project, "one", { item: name });
    const { runId: other } = await startRun(project, "two");
    const { runId: early } = aFence({ runId: "run-early" });
    type Named = Parameters<typeof readInterruption>[1];
    const why = async (named: Omit<Named, "runId">, of = runId) =>
      (await readInterruption(context, { runId: of, ...named }))?.type;
    const give = async (operation: string, named?: RunId) => {
      let stored = "";
      await acceptCommand(owner, command(`${operation}-${named}`, operation, itemId), (commandKey) => {
        stored = commandKey;
        return {
          contract: "urn:factory:pipeline:OwnerCommand:1",
          payload: {
            variant: "cancel",
            commandKey,
            projectId,
            itemId,
            reasonRef: "owner_cancelled",
            ...(named && { runId: named }),
          },
        };
      });
      return { commandKey: stored };
    };
    const stop = await give("StopWork");
    const cancel = await give("CancelWork");
    expect([await why(stop), await why(cancel)]).toStrictEqual(["stop_authorized", "run_cancelled"]);
    expect(await why(await give("ResumeWork", runId))).toBe("resume_explicit");
    expect(await why(await give("RetryWork"))).toBe(undefined);
    expect(await why({ commandKey: "00000000-0000-4000-8000-000000000001" })).toBe(undefined);
    // The run of another item, and a run that has no session yet and so no item in storage.
    expect([await why(cancel, other), await why(cancel, early)]).toStrictEqual([undefined, "run_cancelled"]);
    const one = await give("CancelWork", runId);
    expect([await why(one), await why(one, early)]).toStrictEqual(["run_cancelled", undefined]);

    const targets: RelayTargets = {
      decideItemEnd: () => "cancelled",
      inspect: async () => ({ state: "open" }),
      publishWake: async () => {},
      check: async () => "absent",
      dispatch: async ({ contract }) =>
        contract === "urn:factory:pipeline:OwnerCommand:1"
          ? { variant: "declined", decline: { code: "invalid_request", recovery: { variant: "none" } } }
          : "delivered",
    };
    while (await relayOnce(context, targets));
    expect([await why(cancel), await why(cancel, early)]).toStrictEqual([undefined, undefined]);

    for (const causeRef of [
      "stage_time_over",
      "helper_time_over",
      "unfinishable",
      "workflow_failed",
      itemId,
      `task-${name}-1`,
      secondReviewer(`task-${name}-1`),
    ])
      expect(await why({ causeRef }), causeRef).toBe("run_cancelled");
    const absent = "0".repeat(64);
    for (const causeRef of [`item-${absent}`, `task-${absent}-1`, `${itemId}x`, "successor"])
      expect(await why({ causeRef }, early), causeRef).toBe(undefined);
    expect(await why({ causeRef: itemId }, other)).toBe(undefined);
    expect(await why({ causeRef: secondReviewer(`task-${name}-1`) }, other)).toBe(undefined);
    expect(await why({})).toBe(undefined);
  });

  it("a repair can cancel by item or task before assembly, but cannot cancel another item's run", async () => {
    const project = await setup();
    const key = "b".repeat(64);
    const itemId = `repair-${key}`;
    await submitIntake(
      await project.openAsClient(),
      command("start", "SubmitIntake", "repair"),
      {
        connectorInstanceId: REPAIR_SOURCE,
        sourceObjectId: "original",
        ticket: { identifier: "repair:unit", objective: { text: "Repair", labels: clean } },
        workType: "ticket-first",
      },
      () => ({ ok: true, value: { itemId } }),
      () => ({ code: "invalid_request", recovery: { variant: "none" } }),
    );
    const { runId } = aFence({ runId: "early" });
    const other = await startRun(project, "another");
    for (const causeRef of [itemId, `task-${key}-0`]) {
      if ((await readInterruption(project.context, { runId, causeRef }))?.type !== "run_cancelled")
        expect.unreachable();
      expect(await readInterruption(project.context, { runId: other.runId, causeRef })).toBe(undefined);
    }
  });

  // Why: a record is repeated word for word. What storage learned about the item since must not turn it into another one.
  it("a repeated transition keeps its answer when the item's intake is stored in between", async () => {
    const { openAsClient, context, record } = await setup();
    const first = await record({ causation: root });
    await submitIntake(
      await openAsClient(),
      {
        commandId: "start-1",
        operationName: "SubmitIntake",
        target: "EX-1",
        preconditions: {},
        payload: {},
        originalSchemaId: "urn:factory:intake:SubmitIntake:1",
        causation: { variant: "root", correlationId: "start-1" },
        servingBuild: "test",
      },
      {
        connectorInstanceId: "tracker",
        sourceObjectId: "id-1",
        ticket: { identifier: "EX-1", objective: { text: "Title", labels: clean } },
        workType: "ticket-first",
      },
      () => ({ ok: true, value: { itemId: "item-1" } }),
      () => ({ code: "invalid_request", recovery: { variant: "none" } }),
    );
    expect(await record({ causation: root })).toStrictEqual(first);
    await record({ causation: root, effectSeq: 2, fromState: "running", expectedRevision: 1 });
    if ((await readWork(context, "item-1"))?.item?.workType !== "ticket-first") expect.unreachable();
  });

  // Why: a repeated resume must leave the same revision for the owner to act on.
  it("a run resume stores one revision under its command even when repeated", async () => {
    const { openAsClient, projectId, context, store, asOwner } = await setup();
    const owner = await openAsClient();
    const lab = await Lab.open();
    labs.push(lab);
    const plans = { stagePlans: { build: stage(task("t1", "held")) } };
    // The workflow lab uses a fixed project. Store its transitions in this test's own project.
    const record = ({ stageEvidence, ...request }: TransitionRecordRequest) =>
      store({ ...request, projectId, ...(stageEvidence && { stageEvidence: { ...stageEvidence, projectId } }) });
    await lab.item(plans, { "pipeline.recordTransition.v1": record }, async (item) => {
      const { runs } = await item.until("running", ({ heldTurnSlots }) => heldTurnSlots === 1);
      const [runId] = Object.keys(runs) as RunId[];
      if (!runId) expect.unreachable();
      const { itemId } = item;
      const give = async (variant: "stop" | "resume") => {
        const operation = variant === "stop" ? "StopWork" : "ResumeWork";
        let key = "";
        await acceptCommand(owner, command(variant, operation, itemId), (commandKey) => {
          key = commandKey;
          return {
            contract: "urn:factory:pipeline:OwnerCommand:1",
            payload: { variant, commandKey, projectId, itemId, runId },
          };
        });
        return () => item.command({ variant, runId }, key);
      };
      const stop = await give("stop");
      await stop();
      const before = (await readWork(context, itemId))?.item;
      if (!before) expect.unreachable();
      const resume = await give("resume");
      await resume();
      await resume();
      const after = (await readWork(context, itemId))?.item;
      expect(after?.revision).toBe(before.revision + 1);
      const causes = await asOwner(
        `select header->'causation'->>'commandId' as id from public.ledger_entries
       where project_id=$1 and body->>'factType'='item.transition' and header->'causation'->>'commandId'='resume'`,
        [projectId],
      );
      expect(causes).toStrictEqual([{ id: "resume" }]);
      await item.finishRun("t1");
      if ((await item.result()).item.tag !== "closed") expect.unreachable();
    });
  });

  // Why: the record of a cancel must lead to who asked for it. A key without a stored command proves nobody.
  it("a cancel is recorded with its command, and an unknown key is refused", async () => {
    const { openAsClient, projectId, context, record, asOwner } = await setup();
    await record({ causation: root });
    await acceptCommand(
      await openAsClient(),
      {
        commandId: "cancel-1",
        operationName: "CancelWork",
        target: "item-1",
        preconditions: {},
        payload: {},
        originalSchemaId: "urn:factory:work:CancelWork:1",
        causation: { variant: "root", correlationId: "cancel-1" },
        servingBuild: "test",
      },
      (commandKey) => ({
        contract: "urn:factory:pipeline:OwnerCommand:1",
        payload: { variant: "cancel", commandKey, projectId, itemId: "item-1", reasonRef: "owner_cancelled" },
      }),
    );
    const [row] = await asOwner("select command_key as key from public.command_receipts where project_id=$1", [
      projectId,
    ]);
    const cancel = { effectSeq: 2, expectedRevision: 1, fromState: "running", toState: "stopping" } as const;
    await expect(record({ ...cancel, commandKey: "00000000-0000-4000-8000-000000000001" })).rejects.toMatchObject(
      final("invalid_request"),
    );
    const commandKey = String(row?.key);
    await record({ ...cancel, commandKey });
    const end = { effectSeq: 3, expectedRevision: 2, fromState: "stopping", toState: "cancelled" } as const;
    await record({ ...end, commandKey, reasonRef: "owner_cancelled" });
    const { item } = (await readWork(context, "item-1")) ?? {};
    expect([item?.status, item?.endReason]).toStrictEqual(["cancelled", "owner_cancelled"]);
    const causes = await asOwner(
      `select header->'causation' as causation from public.ledger_entries
     where project_id=$1 and body->>'factType'='item.transition' and header->'causation'->>'variant'='command'`,
      [projectId],
    );
    const cause = { causation: { variant: "command", commandId: "cancel-1", correlationId: "cancel-1" } };
    expect(causes).toStrictEqual([cause, cause]);
  });

  // Why: a stage without stored work must never go on to shipping, whatever its run reports.
  it("a stage passes only when the last run of each assignment ended with a stored change", async () => {
    const project = await setup();
    const { projectId, context, asOwner, assess } = project;
    const one = await startRun(project, "one");
    const { itemId } = one;
    let asked = 0;
    const ask = (change: { traversalId?: string; acceptedRevisionRef?: string } = {}) => {
      asked += 1;
      return assess({
        projectId,
        itemId,
        traversalId: "traversal-one",
        stageId: "build",
        requestId: `req-${asked}`,
        ...change,
      });
    };
    const isFinding = async () =>
      expect(await ask()).toStrictEqual({
        variant: "finding",
        findingId: `req-${asked}`,
        kind: "local_fix",
        reasonRef: "no_change_summary",
      });
    const end = (runId: string, tag: string) =>
      asOwner(
        "update public.run_fences set run_state=jsonb_build_object('runId',run_id,'tag',$2::text) where run_id=$1",
        [runId, tag],
      );
    const setHead = (runId: string, head: string) =>
      asOwner("update public.runs set head_revision=$2 where run_id=$1", [runId, head]);
    const summarize = (headRevision: string) => {
      const summary = {
        repository: "repo",
        baseRevision: "b".repeat(40),
        headRevision,
        truncated: false,
        files: [{ path: "a.ts", status: "modified", additions: 1, deletions: 0, binary: false }],
        diffRef: `diff-${headRevision}`,
        diffDigest: digest(["diff", headRevision]),
        commitCount: 1,
        labels: clean,
      };
      const hash = digest({ ...summary, labels: { ...clean } });
      if (!validateChangeSummary(summary)) expect.unreachable();
      return asOwner("insert into public.change_summaries values ($1,$2,$3,decode($4,'hex'),$5)", [
        projectId,
        itemId,
        headRevision,
        hash.slice(7),
        JSON.stringify(summary),
      ]);
    };
    /** Every run records its first move before anything else. */
    const begin = (runId: RunId) =>
      recordRunTransition(
        context,
        {
          projectId,
          runId,
          workflowId: `run/${runId}`,
          effectSeq: 1,
          fromState: "requested",
          toState: "provisioning",
          causation: root,
        },
        () => ({ event: { type: "slots_granted" } }),
        testRunRules,
        {
          eventId: `begin-${runId}`,
          contexts: [{ kind: "run", id: runId }],
          labels: clean,
          provenance: project.provenance(`begin-${runId}`, clean),
          servingBuild: "test",
          causation: root,
        },
      );
    const [first, second] = ["1".repeat(40), "2".repeat(40)];
    await begin(one.runId);
    await end(one.runId, "completed");
    await isFinding();
    // A head without its summary is no evidence either.
    await setHead(one.runId, first);
    await isFinding();
    await summarize(first);
    await end(one.runId, "failed");
    await isFinding();
    await end(one.runId, "completed");
    if ((await ask()).variant !== "passed") expect.unreachable();
    await expect(ask({ traversalId: "traversal-old" })).rejects.toMatchObject(final("stale_revision"));
    // Nothing here can prove an acceptance, so a shipped stage goes to a person.
    if ((await ask({ acceptedRevisionRef: "rev-1" })).variant !== "escalated") expect.unreachable();

    // A later run did the work again. What the first one stored says nothing about its result. Its ID sorts first.
    await asOwner("update public.turns set reserved=false where run_id=$1", [one.runId]);
    const later = await startRun(project, "late", { assignment: "one", item: "one", traversal: "one" });
    if (!(later.runId < one.runId)) expect.unreachable();
    await begin(later.runId);
    await end(later.runId, "completed");
    await isFinding();
    // It can also end before it took a turn.
    await asOwner("delete from public.turn_reservations where assignment_id=$1 and logical_turn_seq=$2", [
      later.assignmentId,
      later.logicalTurn.logicalTurnSeq,
    ]);
    await asOwner("delete from public.turns where run_id=$1", [later.runId]);
    await isFinding();
    await setHead(later.runId, second);
    await isFinding();
    await summarize(second);
    if ((await ask()).variant !== "passed") expect.unreachable();
  });

  // Revocation can win the race with a completed writer's result, leaving its plan posted without a decision.
  for (const delegates of [false, true])
    it(`a replacement writer finishes ${delegates ? "with" : "without"} its own delegation`, async () => {
      const { project, entry, scope, planner, itemId, stage, visit, ask, complete, replaceRuntime } = await split();
      const { context, projectId } = project;
      await complete(planner, undefined, true);
      await replaceRuntime();
      const successor = (name: string) => startRun(project, name, { ...scope, assignment: "planner" });
      const writer = await successor("replacement");
      await complete(writer, "b".repeat(40), delegates);
      await visit(entry.definition.typeId);
      if (delegates) {
        if ((await ask("pending")).variant !== "finding") expect.unreachable();
        const request = await readTogether(context, (read) => read.delegation(writer.runId));
        if (!request) expect.unreachable();
        await recordDelegationDecision(context, request, { reason: "disabled" });
        const alone = await successor("solo");
        await complete(alone, "c".repeat(40));
        await visit(entry.definition.typeId);
        expect(
          await project.advance({
            projectId,
            itemId,
            traversalId: stage.traversalId,
            assignmentId: writer.assignmentId,
            writerRunId: alone.runId,
            round: 1,
            helpers: 0,
            remainingMs: 1200,
            alone: true,
          }),
        ).toStrictEqual({ variant: "done" });
      }
      if ((await ask("replacement")).variant !== "passed") expect.unreachable();
    });

  // A planner's single commit could pass by itself. After a report-only helper, the old rule rejected the whole pass.
  it("only the chosen result passes a split implementation and only with a review stage", async () => {
    const { project, entry, scope, planner, itemId, stage, visit, ask, complete } = await split();
    const { context, projectId, asOwner } = project;
    await complete(planner, "b".repeat(40), true);
    await visit(entry.definition.typeId);
    const request = await readTogether(context, (read) => read.delegation(planner.runId));
    if (!request) expect.unreachable();
    await recordDelegationDecision(context, request, {
      reason: "accepted",
      provider: "local",
      reviewer: null,
      timeLimitMs: 1200,
    });
    if ((await ask("planning")).variant !== "finding") expect.unreachable();
    const helper = (partIndex: number, path: string) =>
      startRun(project, path, {
        ...scope,
        assignment: `helper-${planner.runId}-${partIndex}`,
        helper: { variant: "helper", parentRunId: planner.runId, partIndex, allowedPaths: [path] },
      });
    const progress = {
      projectId,
      itemId,
      traversalId: stage.traversalId,
      assignmentId: planner.assignmentId,
      round: 1,
      helpers: 4,
      remainingMs: 1200,
    };
    const failure = () =>
      project.advance({
        ...progress,
        writerRunId: planner.runId,
        part: { index: 0, runId: aFence().runId, outcome: "failed" },
      });
    await asOwner("update public.session_assemblies set assembly=assembly-'profileId' where run_id=$1", [
      planner.runId,
    ]);
    await expect(failure()).rejects.toThrow(/Missing writer assembly profile/);
    await asOwner("update public.session_assemblies set assembly=$2 where run_id=$1", [
      planner.runId,
      JSON.stringify(planner.assembly),
    ]);
    const next = await failure();
    expect(next).toMatchObject({ variant: "helper", index: 2, count: 4, profileId: planner.assembly.profileId });
    expect(await failure()).toStrictEqual(next);
    const committed = await helper(2, "tests");
    const head = { headRevision: "d".repeat(40), journalId: await complete(committed, "d".repeat(40)) };
    await visit(entry.definition.typeId);
    expect(
      await project.advance({
        ...progress,
        writerRunId: planner.runId,
        part: { index: 2, runId: committed.runId, outcome: "done" },
      }),
    ).toMatchObject({ variant: "helper", index: 3, count: 4 });
    const report = await helper(3, "docs");
    await complete(report);
    await visit(entry.definition.typeId);
    const part = { index: 3, runId: report.runId, outcome: "done" } as const;
    const advance = () => project.advance({ ...progress, writerRunId: planner.runId, part });
    if ((await advance()).variant !== "closing") expect.unreachable();
    if ((await advance()).variant !== "closing") expect.unreachable();
    const saved = await readTogether(context, (read) => read.delegation(planner.runId));
    expect(saved?.ends).toStrictEqual([
      { outcome: "failed" },
      { outcome: "skipped" },
      { outcome: "done", head, reportRef: digestBytes(Buffer.from(committed.runId)) },
      { outcome: "done", reportRef: digestBytes(Buffer.from(report.runId)) },
    ]);
    const unchanged = await startRun(project, "unchanged", { ...scope, assignment: "planner" });
    await complete(unchanged);
    await visit(entry.definition.typeId);
    expect(await project.advance({ ...progress, writerRunId: unchanged.runId })).toStrictEqual({ variant: "done" });
    expect(await ask("unchanged")).toMatchObject({ variant: "finding", reasonRef: "no_change_summary" });
    const closing = await startRun(project, "closing", { ...scope, assignment: "planner" });
    const headRevision = "c".repeat(40);
    const journalId = await complete(closing, headRevision);
    await visit(entry.definition.typeId);
    await expect(project.advance({ ...progress, round: 2, writerRunId: closing.runId })).rejects.toMatchObject(
      final("invalid_request"),
    );
    expect(await project.advance({ ...progress, writerRunId: closing.runId })).toStrictEqual({ variant: "done" });
    expect(await readTogether(context, (read) => read.stageFinal(itemId, stage.traversalId))).toStrictEqual({
      runId: closing.runId,
      headRevision,
      journalId,
    });
    if ((await ask("closing")).variant !== "passed") expect.unreachable();
    await visit(shippedType("ticket-first").entry.definition.typeId);
    if ((await ask("no-review")).variant !== "finding") expect.unreachable();
  });

  // Why: a review commits nothing, so asking it for a change would send every one of them back.
  it("a stage that writes nothing passes once its run is completed", async () => {
    const project = await setup({ writes: (_workType, stageId) => stageId !== "build" });
    const { asOwner, assess, projectId } = project;
    const { runId, itemId } = await startRun(project, "one");
    const request = { projectId, itemId, traversalId: "traversal-one", stageId: "build" };
    if ((await assess({ ...request, requestId: "req-1" })).variant !== "finding") expect.unreachable();
    await asOwner(
      "update public.run_fences set run_state=jsonb_build_object('runId',run_id,'tag','completed') where run_id=$1",
      [runId],
    );
    if ((await assess({ ...request, requestId: "req-2" })).variant !== "passed") expect.unreachable();
  });

  it("a shipped stage passes on its stored acceptance", async () => {
    const project = await setup({ isAccepted: async ({ acceptedRevisionRef }) => acceptedRevisionRef === "rev-1" });
    const { itemId } = await startRun(project, "one");
    const { projectId } = project;
    const request = { projectId, itemId, traversalId: "traversal-one", stageId: "build", requestId: "req-1" };
    const passed = await project.assess({ ...request, acceptedRevisionRef: "rev-1" });
    if (!(passed.variant === "passed")) expect.unreachable();
    if (passed.evidence.acceptedRevisionRef !== "rev-1") expect.unreachable();
    if ((await project.assess({ ...request, acceptedRevisionRef: "rev-2" })).variant !== "escalated")
      expect.unreachable();
  });

  // Why: an owner checkpoint and both readable artifacts on the same route must survive separate activity calls.
  for (const scenario of ["2", "decline", "replacement run"])
    it(`research assessment after direction ${scenario}`, async () => {
      const { files, seal, judge, owner, context, itemId, record } = await writtenResults("research");
      const brief = await seal("brief");
      if ((await judge(brief)).variant !== "pending") expect.unreachable();
      const choice = scenario === "decline" ? "decline" : "2";
      const answer = await submitDirection(
        owner,
        {
          ...command("direction", "SubmitDirection", itemId),
          preconditions: { expectedRevision: "1" },
          payload: { choice, traversalId: brief.traversalId, resultDigest: brief.resultDigest },
        },
        2,
      );
      if (answer.disposition !== "applied") expect.unreachable();
      if (scenario === "replacement run") {
        const replacement = await seal("brief", undefined, "replacement");
        expect(replacement.resultDigest).not.toBe(brief.resultDigest);
        const refused = await judge(replacement);
        if (!(refused.variant === "finding")) expect.unreachable();
        if (refused.reasonRef !== "runtime_revoked") expect.unreachable();
        return;
      }
      if (choice === "decline") files.delete(brief.resultDigest);
      const first = await judge(brief);
      if (choice === "decline") {
        if (!(first.variant === "finding" && first.reasonRef === "direction_declined")) expect.unreachable();
        return;
      }
      if (!(first.variant === "passed")) expect.unreachable();
      const move = { itemId, workflowId: `wi/${itemId}`, fromState: "running", causation: root } as const;
      await record({ ...move, effectSeq: 2, expectedRevision: 1, stageEvidence: first.evidence });
      const report = await seal("report");
      const bytes = files.get(report.resultDigest);
      if (!bytes) expect.unreachable();
      files.delete(report.resultDigest);
      const missing = await judge(report);
      if (!(missing.variant === "finding" && missing.reasonRef === "invalid_report")) expect.unreachable();
      files.set(report.resultDigest, bytes);
      const last = await judge(report);
      if (!(last.variant === "passed")) expect.unreachable();
      await record({ ...move, effectSeq: 3, expectedRevision: 2, toState: "delivered", stageEvidence: last.evidence });
      expect((await readStageOutputs(context, itemId)).map((o) => o.outputId)).toStrictEqual(["brief", "report"]);
    });

  it("plan assessment passes brief and delivers without an owner direction when the direction is decided", async () => {
    const { seal, judge, owner, context, itemId, record, projectId, assess } = await writtenResults(
      "research",
      "Plan: Parse durations",
    );
    const decided = await seal("direction");
    const declined = await submitDirection(
      owner,
      {
        ...command("direction", "SubmitDirection", itemId),
        preconditions: { expectedRevision: "1" },
        payload: { choice: "decline", traversalId: decided.traversalId, resultDigest: decided.resultDigest },
      },
      0,
    );
    expect(declined.disposition).toBe("declined");
    const first = await judge(decided);
    if (first.variant !== "passed") expect.unreachable();
    expect(first.evidence.checkpoints).toStrictEqual([]);
    const move = { itemId, workflowId: `wi/${itemId}`, fromState: "running", causation: root } as const;
    await record({ ...move, effectSeq: 2, expectedRevision: 1, stageEvidence: first.evidence });
    const report = await seal("report");
    const last = await judge(report);
    if (last.variant !== "passed") expect.unreachable();
    expect(
      await assess({
        projectId,
        itemId,
        stageId: "investigate",
        traversalId: report.traversalId,
        requestId: "without-review",
        planCheck: "review",
      }),
    ).toMatchObject({ variant: "finding", kind: "rejected", reasonRef: "plan_reviewer_missing" });
    await record({ ...move, effectSeq: 3, expectedRevision: 2, toState: "delivered", stageEvidence: last.evidence });
    expect((await readStageOutputs(context, itemId)).map((o) => o.outputId)).toStrictEqual(["brief", "report"]);
  });

  // A finding ends the item with its sealed text. For a bug only the exact report can become writer input.
  for (const end of ["non_bug", "refused", "red"] as const)
    it(`stored bug assessment with ${end}`, async () => {
      const { seal, judge, record, itemId, context, sourceRevision, asOwner, projectId } = await writtenResults("bug");
      const first = await judge(await seal("triage", end === "non_bug" ? end : "bug"));
      if (end === "non_bug") {
        if (!(first.variant === "finding" && first.reasonRef === "triage_non_bug")) expect.unreachable();
        if (!(await readTogether(context, (read) => read.stageResult(itemId)))) expect.unreachable();
        return;
      }
      if (first.variant !== "passed") expect.unreachable();
      const move = { itemId, workflowId: `wi/${itemId}`, fromState: "running", causation: root } as const;
      await record({ ...move, effectSeq: 2, expectedRevision: 1, stageEvidence: first.evidence });
      const visit = await seal("test");
      const pending = await judge(visit);
      if (!(pending.variant === "pending" && pending.reproduction?.resultDigest === visit.resultDigest))
        expect.unreachable();
      const { resultDigest } = visit;
      const red = {
        variant: "red",
        baseRevision: sourceRevision,
        path: testBody.path,
        testDigest: digestBytes(Buffer.from(testBody.source)),
        runnerDigest: digest("runner"),
        name: "sum",
        line: 1,
        column: 56,
      } as const;
      for (const change of [
        { baseRevision: "b".repeat(40) },
        { path: "tests/other.test.mjs" },
        { testDigest: digest("different") },
      ]) {
        const wrong = await judge(visit, { resultDigest, outcome: { ...red, ...change } });
        if (!(wrong.variant === "finding" && wrong.reasonRef === "invalid_bug_result")) expect.unreachable();
      }
      if (end === "refused") {
        const refused = await judge(visit, { resultDigest, outcome: { variant: "refused", reason: "already_passes" } });
        if (!(refused.variant === "finding" && refused.reasonRef === "reproduction_refused")) expect.unreachable();
        if ((await judge(visit, { resultDigest, outcome: red })).variant !== "finding") expect.unreachable();
        return;
      }
      // Bypass assessment to check the storage boundary itself.
      const wrongBase = { resultDigest, outcome: { ...red, baseRevision: "b".repeat(40) } };
      await expect(recordReproduction(context, itemId, visit.traversalId, wrongBase)).rejects.toMatchObject({
        code: "stale_revision",
      });
      const last = await judge(visit, { resultDigest, outcome: red });
      if (last.variant !== "passed") expect.unreachable();
      if ((await judge(visit)).variant !== "passed") expect.unreachable();
      const advance = () => record({ ...move, effectSeq: 3, expectedRevision: 2, stageEvidence: last.evidence });
      // Simulate a report stored before the base check.
      const replaceReport = (report: UntrustedReproduction) =>
        asOwner("update public.untrusted_reproductions set report=$2 where project_id=$1", [
          projectId,
          JSON.stringify(report),
        ]);
      await replaceReport(wrongBase);
      await expect(advance()).rejects.toMatchObject(final("invalid_request"));
      await replaceReport({ resultDigest, outcome: red });
      await advance();
      await record({
        ...move,
        effectSeq: 4,
        expectedRevision: 3,
        enteredStage: { stageId: "implement", traversalId: "writer" },
      });
      const input = await readTogether(context, (read) => read.bugInput(itemId, "implement"));
      expect(input?.untrustedRed).toStrictEqual(red);
      await expect(
        record({
          ...move,
          effectSeq: 5,
          expectedRevision: 4,
          toState: "delivered",
          stageEvidence: { ...last.evidence, traversalId: "writer", stageId: "implement", outputs: [] },
        }),
      ).rejects.toMatchObject(final("invalid_request"));
      await replaceReport(wrongBase);
      expect(await readTogether(context, (read) => read.bugInput(itemId, "implement"))).toBe(null);
    });
});
