import assert from "node:assert/strict";
import { test } from "node:test";
import type { RunId } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { contextActivities } from "@acharapakha/factory-features/context/activities";
import {
  bindBatch,
  commitTurn,
  readLedger,
  readRunEvidence,
  recordActivity,
  recordRunTransition,
  reserveTurn,
} from "@acharapakha/factory-platform-db";
import { clean, type LiveProject, openProject, startRun, untrusted } from "@acharapakha/factory-platform-db/live-run";
import { aFence, aTurnCommit, testChannelRules, testRunRules } from "@acharapakha/factory-testkit";
import { ApplicationFailure } from "@temporalio/activity";

type Run = Awaited<ReturnType<typeof startRun>>;

function moves({ projectId, context, provenance }: LiveProject, runId: RunId) {
  let fromState = "requested";
  let effectSeq = 0;
  const causation = { variant: "root", correlationId: runId } as const;
  return async (toState: string, event: Parameters<typeof testRunRules.runTransition>[1]) => {
    const eventId = `move-${runId}-${++effectSeq}`;
    await recordRunTransition(
      context,
      { projectId, runId, workflowId: `run/${runId}`, effectSeq, fromState, toState, causation },
      () => ({ event }),
      testRunRules,
      {
        eventId,
        contexts: [{ kind: "run", id: runId }],
        labels: clean,
        provenance: provenance(eventId, clean),
        causation,
        servingBuild: "test",
      },
    );
    fromState = toState;
  };
}

async function checkpoint(
  { context }: LiveProject,
  move: ReturnType<typeof moves>,
  { logicalTurn, fence }: Run,
  wipCommit?: string,
) {
  await move("admitting", { type: "admit_requested", inputAvailable: true, paused: false, ownerInput: false });
  await move("in_turn", { type: "turn_reserved", turn: logicalTurn });
  const batchId = `batch-${logicalTurn.logicalTurnSeq}`;
  await bindBatch(
    context,
    { logicalTurn, fence },
    { variant: "objective_only", logicalTurn, batchId, objectiveRef: "objective", possiblySeen: false, refused: [] },
    testChannelRules,
    digest("objective"),
  );
  const command = aTurnCommit({ logicalTurn, fence, batchId, checkpointId: `checkpoint-${batchId}` });
  await commitTurn(
    context,
    command,
    {
      labels: clean,
      ...(wipCommit ? {} : { resultRef: command.journalRef }),
      completion: {
        variant: "completed",
        logicalTurn,
        fence,
        journalRef: command.journalRef,
        journalDigest: digest(command.journalRef),
        usageRef: "usage",
        consumedDeliveryIds: [],
        stagedRequests: [],
        failureObservations: [],
        stopReason: "end",
        ...(wipCommit ? { turnOutcome: "continue", wipCommit } : { turnOutcome: "result" }),
      },
    },
    testChannelRules,
  );
  const covered = (await readLedger(context, 0, 100)).at(-1)?.position;
  await move("idle", { type: "turn_committed", outcome: wipCommit ? "continue" : "result" });
  return { resultRef: command.journalRef, covered };
}

const refused = (code: string) => (error: unknown) =>
  error instanceof ApplicationFailure && error.nonRetryable === true && error.type === code;

test("concurrent completions and replay keep one item fact at the original coverage with all source labels", async (t) => {
  const project = await openProject(t);
  const { projectId, context } = project;
  const run = await startRun(project, "writer");
  const { runId, assignmentId, itemId, fence } = run;
  const move = moves(project, runId);
  await move("provisioning", { type: "slots_granted" });
  const commit = "b".repeat(40);
  await move("idle", { type: "sandbox_ready" });
  await checkpoint(project, move, run, commit);
  const logicalTurn = await reserveTurn(context, { projectId, assignmentId, fence, requestId: "second" }, testRunRules);
  const { resultRef, covered } = await checkpoint(project, move, { ...run, logicalTurn });
  await move("completed", { type: "task_result_submitted" });
  await recordActivity(
    context,
    { workflowId: "labels", effectSeq: 0, operation: "receive", input: null },
    async (ops) => {
      await ops.raiseContextLabels({ kind: "run", id: runId }, untrusted("run"), "received");
      await ops.raiseContextLabels({ kind: "assignment", id: assignmentId }, untrusted("assignment"), "received");
      await ops.raiseContextLabels(
        { kind: "item", id: itemId },
        { ...clean, sensitive: true, sSources: ["item"] },
        "received",
      );
      return { result: null };
    },
  );
  const call = contextActivities({ context, build: "worker" })["context.recordSummary.v1"];
  const request = { projectId, runId, outcome: { variant: "completed", runId, resultRef } } as const;
  await assert.rejects(
    call({ ...request, outcome: { ...request.outcome, resultRef: "unknown" } }),
    refused("invalid_request"),
  );
  const [first, second] = await Promise.all([call(request), call(request)]);
  const summaryId = `outline-${digest(["run.outline", projectId, runId]).slice(7)}`;
  assert.deepEqual(first, { summaryId });
  assert.deepEqual(second, first);
  await assert.rejects(
    call({ ...request, outcome: { ...request.outcome, resultRef: "changed" } }),
    refused("IDEMPOTENCY_CONFLICT"),
  );
  await assert.rejects(call({ ...request, outcome: { variant: "cancelled", runId } }), refused("IDEMPOTENCY_CONFLICT"));
  assert.deepEqual(await contextActivities({ context, build: "another" })["context.recordSummary.v1"](request), first);

  const reader = await startRun(project, "next", { item: "writer" });
  const { entries, runs } = await readRunEvidence(context, reader.fence, (value) => ({ value, labels: value.labels }));
  assert.equal(entries.length, 1);
  const [entry] = entries;
  assert.equal(entry?.id, summaryId);
  assert.deepEqual(entry?.producer, project.actor);
  assert.equal(entry?.provenanceRef, summaryId);
  assert.deepEqual(entry?.labels, {
    untrusted: true,
    uSources: ["assignment", "run"],
    sensitive: true,
    sSources: ["item"],
  });
  assert.deepEqual(entry?.body, {
    variant: "fact",
    factType: "run.outline",
    subjectId: runId,
    statement: `Writer completed in 2 turns. Last recorded commit: ${commit}.`,
    evidence: [],
  });
  assert.deepEqual(
    runs.find((r) => r.runId === runId),
    {
      runId,
      itemId,
      assignmentId,
      traversalId: "traversal-writer",
      role: "lead",
      beganAt: 1,
      turns: 2,
      coversThrough: covered,
      commit,
      reviewedHead: null,
    },
  );
});

test("a completed reviewer names the head under review without a verdict", async (t) => {
  const project = await openProject(t);
  const { projectId, context } = project;
  const head = "a".repeat(40);
  const run = await startRun(project, "review", { reviews: head });
  const { runId } = run;
  const move = moves(project, runId);
  await move("provisioning", { type: "slots_granted" });
  await move("idle", { type: "sandbox_ready" });
  const { resultRef } = await checkpoint(project, move, run);
  await move("completed", { type: "task_result_submitted" });
  const call = contextActivities({ context, build: "worker" })["context.recordSummary.v1"];
  await call({ projectId, runId, outcome: { variant: "completed", runId, resultRef } });
  const reader = await startRun(project, "next", { item: "review" });
  const { entries, runs } = await readRunEvidence(context, reader.fence, (value) => ({ value, labels: value.labels }));
  assert.equal(entries[0]?.body.statement, `Reviewer completed in 1 turn. Head under review: ${head}.`);
  const review = runs.find((r) => r.runId === runId);
  assert.equal(review?.role, "validator");
  assert.equal(review?.reviewedHead, head);
  assert.equal(review?.commit, null);
});

test("runs without committed turns keep start order and coverage even when outlines arrive in reverse order", async (t) => {
  const project = await openProject(t);
  const { projectId, context } = project;
  const call = contextActivities({ context, build: "worker" })["context.recordSummary.v1"];
  const a = await startRun(project, "z");
  const first = moves(project, a.runId);
  await first("suspended", { type: "binding_exhausted" });
  await first("superseded", { type: "failover_decided" });
  const b = await startRun(project, "a", { item: "z" });
  const second = moves(project, b.runId);
  await second("provisioning", { type: "slots_granted" });
  const request = {
    projectId,
    runId: b.runId,
    outcome: { variant: "failed", runId: b.runId, cause: "auth_isolation_unsupported" },
  } as const;
  await assert.rejects(call(request), refused("invalid_request"));
  // Control records a broader failure than the workflow returns.
  await second("failed", { type: "provision_failed" });
  await call(request);
  await assert.rejects(
    call({ ...request, outcome: { ...request.outcome, cause: "provision_failed" } }),
    refused("IDEMPOTENCY_CONFLICT"),
  );
  await call({
    projectId,
    runId: a.runId,
    outcome: { variant: "superseded", runId: a.runId, cause: "failover_decided" },
  });
  const reader = await startRun(project, "next", { item: "z" });
  await moves(project, reader.runId)("provisioning", { type: "slots_granted" });
  const { entries, runs } = await readRunEvidence(context, reader.fence, (value) => ({ value, labels: value.labels }));
  assert.deepEqual(
    runs.map((r) => [r.runId, r.beganAt, r.coversThrough, r.turns]),
    [
      [a.runId, 1, 1, 0],
      [b.runId, 3, 3, 0],
      [reader.runId, 7, 7, 0],
    ],
  );
  assert.deepEqual(
    entries.map((e) => e.body.statement),
    [
      "Writer failed in 0 turns. Reason: auth_isolation_unsupported.",
      "Writer superseded in 0 turns. Reason: failover_decided.",
    ],
  );
});

test("a cancellation before the first attempt belongs only to its run", async (t) => {
  const project = await openProject(t);
  const { projectId, context } = project;
  const { runId } = aFence();
  await moves(project, runId)("cancelled", { type: "run_cancelled" });
  const call = contextActivities({ context, build: "worker" })["context.recordSummary.v1"];
  const { summaryId } = await call({ projectId, runId, outcome: { variant: "cancelled", runId } });
  assert.deepEqual(await readLedger(context, 1, 100), [
    {
      position: 2,
      eventId: summaryId,
      aggregate: { kind: "run", id: runId, revision: 2 },
      body: {
        variant: "fact",
        factType: "run.outline",
        subjectId: runId,
        statement: "Run cancelled in 0 turns.",
        evidence: [],
      },
    },
  ]);
});
