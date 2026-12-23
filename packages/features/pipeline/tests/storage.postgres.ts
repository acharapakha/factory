// The item's stored transitions and stage checks on PostgreSQL. Run by packages/platform-db/tests/postgres.sh.
import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { type TransitionRecordRequest, validateItemId } from "@acharapakha/factory-contracts";
import { acceptCommand, readWork } from "@acharapakha/factory-platform-db";
import { openProject, startRun } from "@acharapakha/factory-testkit/live-run";
import { type PipelineOptions, pipelineActivities } from "../src/activities/index.ts";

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
  return {
    ...project,
    record: (change: Partial<TransitionRecordRequest>) => {
      const itemId = "item-1";
      assert.ok(validateItemId(itemId));
      return activities["pipeline.recordTransition.v1"]({
        projectId,
        itemId,
        workflowId: `wi/${itemId}`,
        effectSeq: 1,
        fromState: "received",
        toState: "running",
        ...change,
      });
    },
    assess: activities["pipeline.assessStage.v1"],
  };
}
const root = { variant: "root", correlationId: "corr-1" } as const;
const final = (type: string) => ({ type, nonRetryable: true });

// Why: the workflow repeats a record whose answer was lost. A second row would give it a wrong revision.
test("a transition is stored once and its number is the answer", async (t) => {
  const { context, record, asOwner, projectId } = await setup(t);
  const [first, again] = await Promise.all([record({ causation: root }), record({ causation: root })]);
  assert.deepEqual([first.revision, again], [1, first]);
  const enteredStage = { stageId: "implement", traversalId: "trv-1" };
  const wait = "2030-01-01T00:00:00.000Z";
  const second = await record({ effectSeq: 2, fromState: "running", causation: root, enteredStage, ciWaitUntil: wait });
  assert.equal(second.revision, 2);
  const work = await readWork(context, "item-1");
  assert.deepEqual([work?.traversal?.stageId, work?.item?.ciWaitUntil], ["implement", wait]);
  await assert.rejects(
    record({ causation: { variant: "root", correlationId: "other" } }),
    final("IDEMPOTENCY_CONFLICT"),
  );
  await assert.rejects(record({ effectSeq: 3, causation: root }), final("stale_revision"));
  const facts = await asOwner("select count(*)::int as n from public.fact_feed where project_id=$1", [projectId]);
  assert.deepEqual(facts, [{ n: 2 }]);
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
  const cancel = { effectSeq: 2, fromState: "running", toState: "cancelled", reasonRef: "owner_cancelled" } as const;
  await assert.rejects(
    record({ ...cancel, commandKey: "00000000-0000-4000-8000-000000000001" }),
    final("invalid_request"),
  );
  await record({ ...cancel, commandKey: String(row?.key) });
  const { item } = (await readWork(context, "item-1")) ?? {};
  assert.deepEqual([item?.status, item?.endReason], ["cancelled", "owner_cancelled"]);
  const causes = await asOwner(
    "select header->'causation' as causation from public.ledger_entries where project_id=$1 and header->'causation'->>'variant'='command'",
    [projectId],
  );
  assert.deepEqual(causes, [{ causation: { variant: "command", commandId: "cancel-1", correlationId: "cancel-1" } }]);
});

// Why: a stage without stored work must never go on to shipping, whatever its run reports.
test("a stage passes only when each assignment ended with a stored change", async (t) => {
  const project = await setup(t);
  const { projectId, asOwner, assess } = project;
  const run = await startRun(project, "one");
  const { itemId } = run;
  const request = { projectId, itemId, traversalId: "traversal-one", stageId: "build", requestId: "req-1" };
  const finding = { variant: "finding", findingId: "req-1", kind: "local_fix", reasonRef: "no_change_summary" };
  const end = (tag: string) =>
    asOwner(
      "update public.run_fences set run_state=jsonb_build_object('runId',run_id,'tag',$2::text) where run_id=$1",
      [run.runId, tag],
    );
  await end("completed");
  assert.deepEqual(await assess(request), finding);
  // A head without its summary is no evidence either.
  await asOwner("update public.runs set head_revision='head' where run_id=$1", [run.runId]);
  assert.deepEqual(await assess(request), finding);
  await asOwner("insert into public.change_summaries values ($1,$2,'head',decode(repeat('ab',32),'hex'),'{}')", [
    projectId,
    itemId,
  ]);
  await end("failed");
  assert.deepEqual(await assess(request), finding);
  await end("completed");
  assert.equal((await assess(request)).variant, "passed");
  await assert.rejects(assess({ ...request, traversalId: "traversal-old" }), final("stale_revision"));
  // Nothing here can prove an acceptance, so a shipped stage goes to a person.
  assert.equal((await assess({ ...request, acceptedRevisionRef: "rev-1" })).variant, "escalated");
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
