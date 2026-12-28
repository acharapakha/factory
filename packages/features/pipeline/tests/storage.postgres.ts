// The item's stored transitions and stage checks on PostgreSQL. Run by packages/platform-db/tests/postgres.sh.
import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import {
  type DelegateInput,
  type RunId,
  type TransitionRecordRequest,
  type UntrustedReproduction,
  validateChangeSummary,
  validateItemId,
  validateProjectId,
} from "@acharapakha/factory-contracts";
import { canonicalJson, digest, digestBytes } from "@acharapakha/factory-contracts/digest";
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
  recordIndexedDelegation,
  recordReproduction,
  recordRunTransition,
  recordStageFinal,
  recordWorkInterval,
  relayOnce,
  stageDelegation,
  submitDirection,
  submitIntake,
} from "@acharapakha/factory-platform-db";
import { clean, openOwner, openProject, sealResearch, startRun } from "@acharapakha/factory-platform-db/live-run";
import { aFence, aTurnCommit, testChannelRules, testRunRules } from "@acharapakha/factory-testkit";
import {
  type PipelineOptions,
  pinIndexedDelegation,
  pipelineActivities,
  readInterruption,
  recoverIndexedDelegation,
  workflowTiming,
} from "../src/activities/index.ts";
import { Lab, shippedType, stage, task } from "./harness.ts";

async function setup(t: TestContext, options: Partial<PipelineOptions> = {}) {
  const project = await openProject(t);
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
    assert.ok(validateItemId(itemId));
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

// Why: a task can run its sink and then fail. A different end on retry makes the dispatch uncertain for good.
test("a repeated workflow task records one dispatch and a conflict stays incomplete", async (t) => {
  const project = await openProject(t);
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
  assert.deepEqual(await rows(), [{ incomplete: false }]);
  fn(source, { ...dispatch, endMs: 21 });
  fn(source, dispatch);
  await Promise.all(writes.map((w) => w.promise));
  assert.deepEqual(await rows(), [{ incomplete: true }]);
});

// Why: the workflow repeats a record whose answer was lost. A second row would give it a wrong revision.
test("a transition is stored once and its number is the answer", async (t) => {
  const { context, record, request, store, asOwner, projectId } = await setup(t);
  const [first, again] = await Promise.all([record({ causation: root }), record({ causation: root })]);
  assert.deepEqual([first.revision, again], [1, first]);
  const enteredStage = { stageId: "implement", traversalId: "trv-1" };
  const wait = "2030-01-01T00:00:00.000Z";
  const move = { fromState: "running", causation: root } as const;
  const second = await record({ ...move, effectSeq: 2, expectedRevision: 1, enteredStage, ciWaitUntil: wait });
  assert.equal(second.revision, 2);
  const work = await readWork(context, "item-1");
  assert.deepEqual([work?.traversal?.stageId, work?.item?.ciWaitUntil], ["implement", wait]);
  await assert.rejects(
    record({ causation: { variant: "root", correlationId: "other" } }),
    final("IDEMPOTENCY_CONFLICT"),
  );
  await assert.rejects(record({ effectSeq: 3, causation: root }), final("stale_revision"));
  // It arrives late: the stage and the wait stored since would be lost.
  await assert.rejects(record({ ...move, effectSeq: 3, expectedRevision: 1 }), final("stale_revision"));
  const { expectedRevision: _, ...unnumbered } = request({ ...move, effectSeq: 3 });
  await assert.rejects(store(unnumbered), final("invalid_request"));
  const facts = await asOwner("select count(*)::int as n from public.fact_feed where project_id=$1", [projectId]);
  assert.deepEqual(facts, [{ n: 2 }]);
});

// A lost answer must recover the same claim. A stale poll must never take the following delivery.
test("stage entry queues a turn and only its claimant can repeat the grant", async (t) => {
  const { context, projectId, record, request, take } = await setup(t);
  const { itemId } = request({});
  const enteredStage = { stageId: "write", traversalId: "pass-1", turnKind: "agent" } as const;
  const claim = { projectId, itemId, traversalId: enteredStage.traversalId, claimId: "one" };
  await record({ causation: root, enteredStage });
  assert.equal(await take(claim), "granted");
  assert.equal(await take({ ...claim, claimId: "two" }), "waiting");
  assert.equal(await take(claim), "granted");
  await record({
    causation: root,
    fromState: "running",
    expectedRevision: 1,
    effectSeq: 2,
    enteredStage: { stageId: "publish", traversalId: "pass-2", turnKind: "delivery" },
  });
  await assert.rejects(take(claim), final("stale_revision"));
  assert.deepEqual(await listStageTurns(context, "agent"), []);
  assert.equal(await take({ ...claim, traversalId: "pass-2" }), "granted");
  assert.equal((await listStageTurns(context, "delivery"))[0]?.held, true);
});

// A worker for another project must never give up a place or ask for one back.
test("delivery waits belong to the worker's project", async (t) => {
  const { request, startWait, endWait } = await setup(t);
  const projectId = "other";
  assert.ok(validateProjectId(projectId));
  const stage = { projectId, itemId: request({}).itemId, traversalId: "pass" };
  await assert.rejects(startWait({ ...stage, publication: null }), final("invalid_request"));
  await assert.rejects(endWait(stage), final("invalid_request"));
});

// A lost answer must be safe to repeat, and a late poll cannot resume a different traversal.
test("a delivery can wait for the target branch and recover its place", async (t) => {
  const { projectId, record, request, startWait, endWait } = await setup(t);
  const stage = { projectId, itemId: request({}).itemId, traversalId: "pass" };
  await record({
    causation: root,
    enteredStage: { stageId: "publish", traversalId: stage.traversalId, turnKind: "delivery" },
  });
  assert.deepEqual(await startWait({ ...stage, publication: "absent" }), { variant: "refused", reason: "cannot_wait" });
  const wait = { ...stage, publication: null };
  assert.deepEqual(await startWait(wait), { variant: "waiting" });
  assert.deepEqual(await startWait(wait), { variant: "waiting" });
  assert.deepEqual(await endWait(stage), { status: "granted" });
  assert.deepEqual(await endWait(stage), { status: "granted" });
  await assert.rejects(endWait({ ...stage, traversalId: "earlier" }), final("stale_revision"));
});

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

// Cleanup still needs the waiting ticket, and a full project must make it wait for its place.
test("one ticket waits beside the ticket taking the only place", async (t) => {
  const { context, projectId, openAsClient, record, request, startWait, endWait } = await setup(t);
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
      () => assert.fail(),
    );
  const stage = { projectId, itemId: request({}).itemId, traversalId: "pass" };
  assert.equal((await start(stage.itemId)).disposition, "applied");
  await record({
    causation: root,
    enteredStage: { stageId: "publish", traversalId: stage.traversalId, turnKind: "delivery" },
  });
  assert.deepEqual(await startWait({ ...stage, publication: null }), { variant: "waiting" });
  assert.equal((await start("item-2")).disposition, "applied");
  assert.deepEqual((await readAdmission(context)).activeItemIds, [stage.itemId, "item-2"]);
  assert.deepEqual(await endWait(stage), { status: "waiting" });
});

// Why: this decides which event ends a run. A stop taken for a cancel ends work that the owner only wanted to pause, and
// a command that was refused or that is for other work must not end this one.
test("only a stored command for this run or its own item interrupts it", async (t) => {
  const project = await setup(t);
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
  assert.deepEqual([await why(stop), await why(cancel)], ["stop_authorized", "run_cancelled"]);
  assert.equal(await why(await give("ResumeWork", runId)), "resume_explicit");
  assert.equal(await why(await give("RetryWork")), undefined);
  assert.equal(await why({ commandKey: "00000000-0000-4000-8000-000000000001" }), undefined);
  // The run of another item, and a run that has no session yet and so no item in storage.
  assert.deepEqual([await why(cancel, other), await why(cancel, early)], [undefined, "run_cancelled"]);
  const one = await give("CancelWork", runId);
  assert.deepEqual([await why(one), await why(one, early)], ["run_cancelled", undefined]);

  const targets: RelayTargets = {
    inspect: async () => ({ state: "open" }),
    publishWake: async () => {},
    check: async () => "absent",
    dispatch: async ({ contract }) =>
      contract === "urn:factory:pipeline:OwnerCommand:1"
        ? { variant: "declined", decline: { code: "invalid_request", recovery: { variant: "none" } } }
        : "delivered",
  };
  while (await relayOnce(context, targets));
  assert.deepEqual([await why(cancel), await why(cancel, early)], [undefined, undefined]);

  for (const causeRef of [
    "stage_time_over",
    "helper_time_over",
    "unfinishable",
    "workflow_failed",
    itemId,
    `task-${name}-1`,
  ])
    assert.equal(await why({ causeRef }), "run_cancelled", causeRef);
  const absent = "0".repeat(64);
  for (const causeRef of [`item-${absent}`, `task-${absent}-1`, `${itemId}x`, "successor"])
    assert.equal(await why({ causeRef }, early), undefined, causeRef);
  assert.equal(await why({ causeRef: itemId }, other), undefined);
  assert.equal(await why({}), undefined);
});

test("a repair can cancel by item or task before assembly, but cannot cancel another item's run", async (t) => {
  const project = await setup(t);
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
    assert.equal((await readInterruption(project.context, { runId, causeRef }))?.type, "run_cancelled");
    assert.equal(await readInterruption(project.context, { runId: other.runId, causeRef }), undefined);
  }
});

// Why: a record is repeated word for word. What storage learned about the item since must not turn it into another one.
test("a repeated transition keeps its answer when the item's intake is stored in between", async (t) => {
  const { openAsClient, context, record } = await setup(t);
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
  assert.deepEqual(await record({ causation: root }), first);
  await record({ causation: root, effectSeq: 2, fromState: "running", expectedRevision: 1 });
  assert.equal((await readWork(context, "item-1"))?.item?.workType, "ticket-first");
});

// Why: a repeated resume must leave the same revision for the owner to act on.
test("a run resume stores one revision under its command even when repeated", async (t) => {
  const { openAsClient, projectId, context, store, asOwner } = await setup(t);
  const owner = await openAsClient();
  const lab = await Lab.open();
  t.after(() => lab.env.teardown());
  const plans = { stagePlans: { build: stage(task("t1", "held")) } };
  // The workflow lab uses a fixed project. Store its transitions in this test's own project.
  const record = ({ stageEvidence, ...request }: TransitionRecordRequest) =>
    store({ ...request, projectId, ...(stageEvidence && { stageEvidence: { ...stageEvidence, projectId } }) });
  await lab.item(plans, { "pipeline.recordTransition.v1": record }, async (item) => {
    const { runs } = await item.until("running", ({ heldTurnSlots }) => heldTurnSlots === 1);
    const [runId] = Object.keys(runs) as RunId[];
    assert.ok(runId);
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
    assert.ok(before);
    const resume = await give("resume");
    await resume();
    await resume();
    const after = (await readWork(context, itemId))?.item;
    assert.equal(after?.revision, before.revision + 1);
    const causes = await asOwner(
      `select header->'causation'->>'commandId' as id from public.ledger_entries
       where project_id=$1 and body->>'factType'='item.transition' and header->'causation'->>'commandId'='resume'`,
      [projectId],
    );
    assert.deepEqual(causes, [{ id: "resume" }]);
    await item.finishRun("t1");
    assert.equal((await item.result()).item.tag, "closed");
  });
});

// Why: the record of a cancel must lead to who asked for it. A key without a stored command proves nobody.
test("a cancel is recorded with its command, and an unknown key is refused", async (t) => {
  const { openAsClient, projectId, context, record, asOwner } = await setup(t);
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
  await assert.rejects(
    record({ ...cancel, commandKey: "00000000-0000-4000-8000-000000000001" }),
    final("invalid_request"),
  );
  const commandKey = String(row?.key);
  await record({ ...cancel, commandKey });
  const end = { effectSeq: 3, expectedRevision: 2, fromState: "stopping", toState: "cancelled" } as const;
  await record({ ...end, commandKey, reasonRef: "owner_cancelled" });
  const { item } = (await readWork(context, "item-1")) ?? {};
  assert.deepEqual([item?.status, item?.endReason], ["cancelled", "owner_cancelled"]);
  const causes = await asOwner(
    `select header->'causation' as causation from public.ledger_entries
     where project_id=$1 and body->>'factType'='item.transition' and header->'causation'->>'variant'='command'`,
    [projectId],
  );
  const cause = { causation: { variant: "command", commandId: "cancel-1", correlationId: "cancel-1" } };
  assert.deepEqual(causes, [cause, cause]);
});

// Why: a stage without stored work must never go on to shipping, whatever its run reports.
test("a stage passes only when the last run of each assignment ended with a stored change", async (t) => {
  const project = await setup(t);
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
    assert.deepEqual(await ask(), {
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
    assert.ok(validateChangeSummary(summary));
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
  assert.equal((await ask()).variant, "passed");
  await assert.rejects(ask({ traversalId: "traversal-old" }), final("stale_revision"));
  // Nothing here can prove an acceptance, so a shipped stage goes to a person.
  assert.equal((await ask({ acceptedRevisionRef: "rev-1" })).variant, "escalated");

  // A later run did the work again. What the first one stored says nothing about its result. Its ID sorts first.
  await asOwner("update public.turns set reserved=false where run_id=$1", [one.runId]);
  const later = await startRun(project, "late", { assignment: "one", item: "one", traversal: "one" });
  assert.ok(later.runId < one.runId);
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
  assert.equal((await ask()).variant, "passed");
});

async function split(t: TestContext) {
  const { entry } = shippedType("ticket-with-review");
  const project = await setup(t, {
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
    delegate: boolean | DelegateInput["parts"] = false,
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
      parts: Array.isArray(delegate)
        ? delegate
        : [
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
  const read = async (writer: RunId) => {
    const saved = await readTogether(context, (r) => r.delegation(writer));
    assert.ok(saved);
    return saved;
  };
  const prepareFinal = async () => {
    const closing = await startRun(project, "closing", { ...scope, assignment: "planner" });
    const headRevision = "c".repeat(40);
    const journalId = await complete(closing, headRevision);
    return () =>
      recordStageFinal(
        context,
        {
          itemId,
          traversalId: stage.traversalId,
          runId: closing.runId,
          headRevision,
          journalId,
        },
        testChannelRules,
      );
  };
  return { project, entry, scope, planner, itemId, stage, visit, ask, complete, replaceRuntime, read, prepareFinal };
}

// Revocation can win the race with a completed writer's result, leaving its plan posted without a decision.
for (const delegates of [false, true])
  test(`a replacement writer finishes ${delegates ? "with" : "without"} its own delegation`, async (t) => {
    const { project, entry, scope, planner, itemId, stage, visit, ask, complete, replaceRuntime } = await split(t);
    const { context, projectId } = project;
    await complete(planner, undefined, true);
    await replaceRuntime();
    const successor = (name: string) => startRun(project, name, { ...scope, assignment: "planner" });
    const writer = await successor("replacement");
    await complete(writer, "b".repeat(40), delegates);
    await visit(entry.definition.typeId);
    if (delegates) {
      assert.equal((await ask("pending")).variant, "finding");
      const request = await readTogether(context, (read) => read.delegation(writer.runId));
      assert.ok(request);
      await recordDelegationDecision(context, request, { reason: "disabled" });
      const alone = await successor("solo");
      await complete(alone, "c".repeat(40));
      await visit(entry.definition.typeId);
      assert.deepEqual(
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
        { variant: "done" },
      );
    }
    assert.equal((await ask("replacement")).variant, "passed");
  });

const admission = {
  mode: "indexed",
  width: 2,
  decision: { reason: "accepted", provider: "local", reviewer: null, timeLimitMs: 1200 },
} as const;
function parts(...dependencies: number[][]) {
  return dependencies.map((dependsOn, i) => ({ objective: `Part ${i}`, paths: [`part-${i}`], dependsOn }));
}

// A worker can die after the failure commits but before any dependent skips do.
test("indexed delegation recovers siblings and skips, and cannot close over a hole", async (t) => {
  const { project, planner, scope, complete, visit, entry, read: load, prepareFinal } = await split(t);
  const { context } = project;
  await complete(planner, "b".repeat(40), parts([], [], [1], [2]));
  await visit(entry.definition.typeId);
  const read = () => load(planner.runId);
  const request = await read();
  const write = (value: Parameters<typeof recordIndexedDelegation>[2]) =>
    recordIndexedDelegation(context, request, value);
  const counts = { round: 1, helpers: 4 };
  const pin = (start: Parameters<typeof pinIndexedDelegation>[3]) =>
    pinIndexedDelegation(context, planner.runId, counts, start);
  await Promise.all([write(admission), write(admission)]);
  await assert.rejects(write({ ...admission, width: 1 }), /IDEMPOTENCY_CONFLICT/);
  const parser = aFence({ runId: "run-parser" }).runId;
  const cli = aFence({ runId: "run-cli" }).runId;
  const first = { index: 0, runId: parser, head: request.head };
  await Promise.all([pin(first), pin({ index: 1, runId: cli, head: request.head })]);
  await assert.rejects(pin({ ...first, head: { headRevision: "other" } }), /IDEMPOTENCY_CONFLICT/);
  const failure = { index: 1, runId: cli, end: { outcome: "failed" } } as const;
  await Promise.all([write(failure), write(failure)]);
  await assert.rejects(write({ ...failure, end: { outcome: "cancelled" } }), /IDEMPOTENCY_CONFLICT/);
  const interrupted = await read();
  assert.deepEqual(interrupted.indexed?.ends, [null, failure.end, null, null]);
  assert.deepEqual(interrupted.ends, []);
  const recover = async () =>
    recoverIndexedDelegation(await read(), counts, (index) => write({ index, end: { outcome: "skipped" } }));
  const skipped = { outcome: "skipped" };
  assert.deepEqual((await recover()).parts, ["running", failure.end, skipped, skipped]);
  await write(failure);
  await recover();
  assert.deepEqual((await read()).indexed?.ends, [null, failure.end, skipped, skipped]);
  const close = await prepareFinal();
  await assert.rejects(close(), /invalid_request/);
  const helper = await startRun(project, "parser", {
    ...scope,
    assignment: `helper-${planner.runId}-0`,
    helper: { variant: "helper", parentRunId: planner.runId, partIndex: 0, allowedPaths: ["part-0"] },
  });
  const head = { headRevision: "d".repeat(40), journalId: await complete(helper, "d".repeat(40)) };
  const end = { outcome: "done", reportRef: digestBytes(Buffer.from(parser)), head } as const;
  const finish = { index: 0, runId: parser, end };
  await assert.rejects(write({ ...finish, end: { ...end, reportRef: digest("other") } }), /invalid_request/);
  await assert.rejects(write({ ...finish, end: { ...end, head: { ...head, journalId: "wrong" } } }), /invalid_request/);
  await write(finish);
  assert.deepEqual((await recover()).parts, [end, failure.end, skipped, skipped]);
  const saved = await read();
  assert.equal(saved.indexed?.complete, true);
  assert.deepEqual(saved.indexed?.order, [1, 0]);
  assert.deepEqual(saved.head, request.head);
  await close();
  await write(finish);
});

test("width one keeps independent starts on the writer after a committed change", async (t) => {
  const { project, planner, scope, complete, read } = await split(t);
  const { context } = project;
  await complete(planner, "b".repeat(40), parts([], [], []));
  const request = await read(planner.runId);
  await recordIndexedDelegation(context, request, { ...admission, width: 1 });
  const counts = { round: 1, helpers: 3 };
  const pin = (index: number, head = request.head) =>
    pinIndexedDelegation(context, planner.runId, counts, {
      index,
      head,
      runId: aFence({ runId: `run-part-${index}` }).runId,
    });
  await assert.rejects(pin(2), final("invalid_request"));
  const headRevision = "d".repeat(40);
  for (const index of [0, 1]) {
    const schedule = await recoverIndexedDelegation(await read(planner.runId), counts, async () => assert.fail());
    assert.deepEqual(schedule.starts, [index]);
    if (index === 1) await assert.rejects(pin(index, { headRevision }), /Unexpected start/);
    await pin(index);
    const helper = await startRun(project, `part-${index}`, {
      ...scope,
      assignment: `helper-${planner.runId}-${index}`,
      helper: {
        variant: "helper",
        parentRunId: planner.runId,
        partIndex: index,
        allowedPaths: [`part-${index}`],
        startHead: index === 0 ? request.head.headRevision : "f".repeat(40),
      },
    });
    const journalId = await complete(helper, index === 0 ? headRevision : undefined);
    const finish = recordIndexedDelegation(context, request, {
      index,
      runId: helper.runId,
      end: {
        outcome: "done",
        reportRef: digestBytes(Buffer.from(helper.runId)),
        ...(index === 0 && { head: { headRevision, journalId } }),
      },
    });
    if (index === 0) await finish;
    else await assert.rejects(finish, /Unverified helper result/);
  }
  const saved = await read(planner.runId);
  assert.deepEqual(saved.indexed?.pins[1]?.head, request.head);
  assert.deepEqual(saved.indexed?.order, [0]);
  await project.asOwner("update public.items_projection set route=$2 where project_id=$1", [
    project.projectId,
    JSON.stringify([{ stageId: "review", traversalId: "later" }]),
  ]);
  await pin(0);
  await assert.rejects(
    recordIndexedDelegation(context, request, {
      index: 1,
      runId: aFence({ runId: "run-part-1" }).runId,
      end: { outcome: "failed" },
    }),
    /stale_revision/,
  );
});

test("stored order selects starts and an open second round blocks the pass", async (t) => {
  const { project, planner, scope, complete, read, prepareFinal } = await split(t);
  const { context } = project;
  await complete(planner, undefined, parts([]));
  const first = await read(planner.runId);
  await recordIndexedDelegation(context, first, admission);
  const runId = aFence({ runId: "run-first" }).runId;
  await pinIndexedDelegation(context, first.runId, { round: 1, helpers: 1 }, { index: 0, runId, head: first.head });
  await recordIndexedDelegation(context, first, { index: 0, runId, end: { outcome: "failed" } });

  const writer = await startRun(project, "second", { ...scope, assignment: "planner" });
  await complete(writer, undefined, parts([], [], [0], [0], []));
  const second = await read(writer.runId);
  const counts = { round: 2, helpers: 6 };
  const id = (index: number) => aFence({ runId: `run-part-${index}` }).runId;
  const pin = (index: number) =>
    pinIndexedDelegation(context, writer.runId, counts, { index, runId: id(index), head: second.head });
  const fail = (index: number) =>
    recordIndexedDelegation(context, second, { index, runId: id(index), end: { outcome: "failed" } });
  await recordIndexedDelegation(context, second, admission);
  await pin(0);
  await pin(1);
  await fail(1);
  const helper = await startRun(project, "part-0", {
    ...scope,
    assignment: `helper-${writer.runId}-0`,
    helper: { variant: "helper", parentRunId: writer.runId, partIndex: 0, allowedPaths: ["part-0"] },
  });
  await complete(helper);
  await recordIndexedDelegation(context, second, {
    index: 0,
    runId: helper.runId,
    end: { outcome: "done", reportRef: digestBytes(Buffer.from(helper.runId)) },
  });
  const recover = async () => recoverIndexedDelegation(await read(writer.runId), counts, async () => assert.fail());
  assert.deepEqual((await recover()).starts, [2, 4]);
  await pin(2);
  await assert.rejects(pin(3), final("invalid_request"));
  await pin(4);
  const late = await startRun(project, "late", { ...scope, assignment: "planner" });
  await complete(late, undefined, true);
  const pending = await read(late.runId);
  const finalize = await prepareFinal();
  await assert.rejects(finalize(), /Incomplete indexed delegation/);
  await fail(2);
  await pin(3);
  await fail(3);
  await fail(4);
  assert.deepEqual((await read(writer.runId)).indexed?.order, [1, 0, 2, 3, 4]);
  assert.deepEqual((await recover()).starts, []);
  await finalize();
  await assert.rejects(recordIndexedDelegation(context, pending, admission), /stale_revision/);
});

test("a replaced indexed writer accepts no new pins and cannot block the final", async (t) => {
  const { project, planner, complete, read, replaceRuntime, prepareFinal } = await split(t);
  await complete(planner, undefined, parts([]));
  const request = await read(planner.runId);
  await recordIndexedDelegation(project.context, request, admission);
  const finalize = await prepareFinal();
  await assert.rejects(finalize(), /Incomplete indexed delegation/);
  await replaceRuntime();
  await assert.rejects(
    pinIndexedDelegation(
      project.context,
      planner.runId,
      { round: 1, helpers: 1 },
      { index: 0, runId: aFence().runId, head: request.head },
    ),
    /stale_revision/,
  );
  await finalize();
});

// A planner's single commit could pass by itself. After a report-only helper, the old rule rejected the whole pass.
test("only the chosen result passes a split implementation and only with a review stage", async (t) => {
  const { project, entry, scope, planner, itemId, stage, visit, ask, complete } = await split(t);
  const { context, projectId, asOwner } = project;
  await complete(planner, "b".repeat(40), true);
  await visit(entry.definition.typeId);
  const request = await readTogether(context, (read) => read.delegation(planner.runId));
  assert.ok(request);
  await recordDelegationDecision(context, request, {
    reason: "accepted",
    provider: "local",
    reviewer: null,
    timeLimitMs: 1200,
  });
  assert.equal((await ask("planning")).variant, "finding");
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
  await asOwner("update public.session_assemblies set assembly=assembly-'profileId' where run_id=$1", [planner.runId]);
  await assert.rejects(failure(), /Missing writer assembly profile/);
  await asOwner("update public.session_assemblies set assembly=$2 where run_id=$1", [
    planner.runId,
    JSON.stringify(planner.assembly),
  ]);
  const next = await failure();
  assert.partialDeepStrictEqual(next, { variant: "helper", index: 2, count: 4, profileId: planner.assembly.profileId });
  assert.deepEqual(await failure(), next);
  const committed = await helper(2, "tests");
  const head = { headRevision: "d".repeat(40), journalId: await complete(committed, "d".repeat(40)) };
  await visit(entry.definition.typeId);
  assert.partialDeepStrictEqual(
    await project.advance({
      ...progress,
      writerRunId: planner.runId,
      part: { index: 2, runId: committed.runId, outcome: "done" },
    }),
    { variant: "helper", index: 3, count: 4 },
  );
  const report = await helper(3, "docs");
  await complete(report);
  await visit(entry.definition.typeId);
  const part = { index: 3, runId: report.runId, outcome: "done" } as const;
  const advance = () => project.advance({ ...progress, writerRunId: planner.runId, part });
  assert.equal((await advance()).variant, "closing");
  assert.equal((await advance()).variant, "closing");
  const saved = await readTogether(context, (read) => read.delegation(planner.runId));
  assert.deepEqual(saved?.ends, [
    { outcome: "failed" },
    { outcome: "skipped" },
    { outcome: "done", head, reportRef: digestBytes(Buffer.from(committed.runId)) },
    { outcome: "done", reportRef: digestBytes(Buffer.from(report.runId)) },
  ]);
  const unchanged = await startRun(project, "unchanged", { ...scope, assignment: "planner" });
  await complete(unchanged);
  await visit(entry.definition.typeId);
  assert.deepEqual(await project.advance({ ...progress, writerRunId: unchanged.runId }), { variant: "done" });
  assert.partialDeepStrictEqual(await ask("unchanged"), { variant: "finding", reasonRef: "no_change_summary" });
  const closing = await startRun(project, "closing", { ...scope, assignment: "planner" });
  const headRevision = "c".repeat(40);
  const journalId = await complete(closing, headRevision);
  await visit(entry.definition.typeId);
  await assert.rejects(
    project.advance({ ...progress, round: 2, writerRunId: closing.runId }),
    final("invalid_request"),
  );
  assert.deepEqual(await project.advance({ ...progress, writerRunId: closing.runId }), { variant: "done" });
  assert.deepEqual(await readTogether(context, (read) => read.stageFinal(itemId, stage.traversalId)), {
    runId: closing.runId,
    headRevision,
    journalId,
  });
  assert.equal((await ask("closing")).variant, "passed");
  await visit(shippedType("ticket-first").entry.definition.typeId);
  assert.equal((await ask("no-review")).variant, "finding");
});

// Why: a review commits nothing, so asking it for a change would send every one of them back.
test("a stage that writes nothing passes once its run is completed", async (t) => {
  const project = await setup(t, { writes: (_workType, stageId) => stageId !== "build" });
  const { asOwner, assess, projectId } = project;
  const { runId, itemId } = await startRun(project, "one");
  const request = { projectId, itemId, traversalId: "traversal-one", stageId: "build" };
  assert.equal((await assess({ ...request, requestId: "req-1" })).variant, "finding");
  await asOwner(
    "update public.run_fences set run_state=jsonb_build_object('runId',run_id,'tag','completed') where run_id=$1",
    [runId],
  );
  assert.equal((await assess({ ...request, requestId: "req-2" })).variant, "passed");
});

test("a shipped stage passes on its stored acceptance", async (t) => {
  const project = await setup(t, { isAccepted: async ({ acceptedRevisionRef }) => acceptedRevisionRef === "rev-1" });
  const { itemId } = await startRun(project, "one");
  const { projectId } = project;
  const request = { projectId, itemId, traversalId: "traversal-one", stageId: "build", requestId: "req-1" };
  const passed = await project.assess({ ...request, acceptedRevisionRef: "rev-1" });
  assert.ok(passed.variant === "passed");
  assert.equal(passed.evidence.acceptedRevisionRef, "rev-1");
  assert.equal((await project.assess({ ...request, acceptedRevisionRef: "rev-2" })).variant, "escalated");
});

const testBody = {
  path: "tests/sum.test.mjs",
  source: 'import { test } from "node:test"; test("sum", t => t.assert.strictEqual(1, 3));',
};
async function writtenResults(t: TestContext, workType: "research" | "bug") {
  const files = new Map<string, Buffer>();
  const project = await setup(t, { hostId: "fixture", readResult: async (hash) => files.get(hash) });
  const { context, asOwner, projectId, openAsClient, assess, record } = project;
  const owner = await openAsClient();
  const itemId = "item-brief";
  assert.ok(validateItemId(itemId));
  const sourceRevision = "a".repeat(40);
  const started = await submitIntake(
    owner,
    command("start", "SubmitIntake", "EX-1"),
    {
      connectorInstanceId: "tracker",
      sourceObjectId: "issue",
      ticket: { identifier: "EX-1", objective: { text: "Read", labels: clean } },
      workType,
    },
    () => ({ ok: true, value: { itemId } }),
    () => assert.fail(),
  );
  assert.ok(started.resultingRef);
  await recordAdmission(context, started.resultingRef.provenanceRef, {
    variant: "admitted",
    repository: "repo",
    baseRevision: sourceRevision,
  });
  const route: { stageId: string; traversalId: string }[] = [];
  const seal = async (kind: "brief" | "report" | "triage" | "test", verdict = "bug", name: string = kind) => {
    const { runId } = await startRun(project, name, { item: "brief", traversal: kind, assignment: kind });
    const visit = {
      stageId: { brief: "brief", report: "investigate", triage: "triage", test: "reproduce" }[kind],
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
  return { files, seal, judge, owner: verified, context, itemId, record, sourceRevision, asOwner, projectId };
}

// Why: an owner checkpoint and both readable artifacts on the same route must survive separate activity calls.
for (const scenario of ["2", "decline", "replacement run"])
  test(`research assessment after direction ${scenario}`, async (t) => {
    const { files, seal, judge, owner, context, itemId, record } = await writtenResults(t, "research");
    const brief = await seal("brief");
    assert.equal((await judge(brief)).variant, "pending");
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
    assert.equal(answer.disposition, "applied");
    if (scenario === "replacement run") {
      const replacement = await seal("brief", undefined, "replacement");
      assert.notEqual(replacement.resultDigest, brief.resultDigest);
      const refused = await judge(replacement);
      assert.ok(refused.variant === "finding");
      assert.equal(refused.reasonRef, "runtime_revoked");
      return;
    }
    if (choice === "decline") files.delete(brief.resultDigest);
    const first = await judge(brief);
    if (choice === "decline") {
      assert.ok(first.variant === "finding" && first.reasonRef === "direction_declined");
      return;
    }
    assert.ok(first.variant === "passed");
    const move = { itemId, workflowId: `wi/${itemId}`, fromState: "running", causation: root } as const;
    await record({ ...move, effectSeq: 2, expectedRevision: 1, stageEvidence: first.evidence });
    const report = await seal("report");
    const bytes = files.get(report.resultDigest);
    assert.ok(bytes);
    files.delete(report.resultDigest);
    const missing = await judge(report);
    assert.ok(missing.variant === "finding" && missing.reasonRef === "invalid_report");
    files.set(report.resultDigest, bytes);
    const last = await judge(report);
    assert.ok(last.variant === "passed");
    await record({ ...move, effectSeq: 3, expectedRevision: 2, toState: "delivered", stageEvidence: last.evidence });
    assert.deepEqual(
      (await readStageOutputs(context, itemId)).map((o) => o.outputId),
      ["brief", "report"],
    );
  });

// A finding ends the item with its sealed text. For a bug only the exact report can become writer input.
for (const end of ["non_bug", "refused", "red"] as const)
  test(`stored bug assessment with ${end}`, async (t) => {
    const { seal, judge, record, itemId, context, sourceRevision, asOwner, projectId } = await writtenResults(t, "bug");
    const first = await judge(await seal("triage", end === "non_bug" ? end : "bug"));
    if (end === "non_bug") {
      assert.ok(first.variant === "finding" && first.reasonRef === "triage_non_bug");
      assert.ok(await readTogether(context, (read) => read.stageResult(itemId)));
      return;
    }
    assert.equal(first.variant, "passed");
    const move = { itemId, workflowId: `wi/${itemId}`, fromState: "running", causation: root } as const;
    await record({ ...move, effectSeq: 2, expectedRevision: 1, stageEvidence: first.evidence });
    const visit = await seal("test");
    const pending = await judge(visit);
    assert.ok(pending.variant === "pending" && pending.reproduction?.resultDigest === visit.resultDigest);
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
      assert.ok(wrong.variant === "finding" && wrong.reasonRef === "invalid_bug_result");
    }
    if (end === "refused") {
      const refused = await judge(visit, { resultDigest, outcome: { variant: "refused", reason: "already_passes" } });
      assert.ok(refused.variant === "finding" && refused.reasonRef === "reproduction_refused");
      assert.equal((await judge(visit, { resultDigest, outcome: red })).variant, "finding");
      return;
    }
    // Bypass assessment to check the storage boundary itself.
    const wrongBase = { resultDigest, outcome: { ...red, baseRevision: "b".repeat(40) } };
    await assert.rejects(recordReproduction(context, itemId, visit.traversalId, wrongBase), { code: "stale_revision" });
    const last = await judge(visit, { resultDigest, outcome: red });
    assert.equal(last.variant, "passed");
    assert.equal((await judge(visit)).variant, "passed");
    const advance = () => record({ ...move, effectSeq: 3, expectedRevision: 2, stageEvidence: last.evidence });
    // Simulate a report stored before the base check.
    const replaceReport = (report: UntrustedReproduction) =>
      asOwner("update public.untrusted_reproductions set report=$2 where project_id=$1", [
        projectId,
        JSON.stringify(report),
      ]);
    await replaceReport(wrongBase);
    await assert.rejects(advance(), final("invalid_request"));
    await replaceReport({ resultDigest, outcome: red });
    await advance();
    await record({
      ...move,
      effectSeq: 4,
      expectedRevision: 3,
      enteredStage: { stageId: "implement", traversalId: "writer" },
    });
    const input = await readTogether(context, (read) => read.bugInput(itemId, "implement"));
    assert.deepEqual(input?.untrustedRed, red);
    await assert.rejects(
      record({
        ...move,
        effectSeq: 5,
        expectedRevision: 4,
        toState: "delivered",
        stageEvidence: { ...last.evidence, traversalId: "writer", stageId: "implement", outputs: [] },
      }),
      final("invalid_request"),
    );
    await replaceReport(wrongBase);
    assert.equal(await readTogether(context, (read) => read.bugInput(itemId, "implement")), null);
  });
