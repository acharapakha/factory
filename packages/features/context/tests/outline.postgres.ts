import { afterEach, describe, expect, it } from "bun:test";
import type { RunId } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { contextActivities } from "@acharapakha/factory-features/context/activities";
import {
  bindBatch,
  commitTurn,
  fenceAttempt,
  readLedger,
  readRunEvidence,
  recordActivity,
  recordRunTransition,
  reserveTurn,
} from "@acharapakha/factory-platform-db";
import {
  clean,
  closeLiveProjects,
  type LiveProject,
  openProject,
  startRun,
  untrusted,
} from "@acharapakha/factory-platform-db/live-run";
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
  turnOutcome: "continue" | "result" = "result",
  wipCommit?: string,
) {
  await move("admitting", { type: "admit_requested", inputAvailable: true, paused: false, ownerInput: false });
  await move("in_turn", { type: "turn_reserved", turn: logicalTurn });
  const batchId = `batch-${fence.runId}-${logicalTurn.logicalTurnSeq}`;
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
      ...(turnOutcome === "result" && { resultRef: command.journalRef }),
      ...(turnOutcome === "result" &&
        wipCommit && {
          summary: {
            repository: "repo",
            baseRevision: base,
            headRevision: wipCommit,
            truncated: false,
            files: [],
            diffRef: "diff",
            diffDigest: digest("diff"),
            commitCount: 1,
            labels: clean,
          },
        }),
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
        turnOutcome,
        ...(wipCommit && { wipCommit }),
      },
    },
    testChannelRules,
  );
  await move("idle", { type: "turn_committed", outcome: turnOutcome });
  return command.journalRef;
}

const base = "a".repeat(40);
const commit = "b".repeat(40);

const refused = (code: string) => (error: unknown) =>
  error instanceof ApplicationFailure && error.nonRetryable === true && error.type === code;

describe("outline", () => {
  afterEach(closeLiveProjects);

  it("concurrent completions and replay keep one fact with only the item labels and no discarded commit", async () => {
    const project = await openProject();
    const { projectId, context } = project;
    const run = await startRun(project, "writer", { baseRevision: base });
    const { runId, assignmentId, itemId, fence } = run;
    const move = moves(project, runId);
    await move("provisioning", { type: "slots_granted" });
    await move("idle", { type: "sandbox_ready" });
    await checkpoint(project, move, run, "continue", commit);
    const logicalTurn = await reserveTurn(
      context,
      { projectId, assignmentId, fence, requestId: "second" },
      testRunRules,
    );
    const resultRef = await checkpoint(project, move, { ...run, logicalTurn });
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
    await expect(call({ ...request, outcome: { ...request.outcome, resultRef: "unknown" } })).rejects.toMatchObject(
      refused("invalid_request"),
    );
    const [first, second] = await Promise.all([call(request), call(request)]);
    const summaryId = `outline-${digest(["run.outline", projectId, runId]).slice(7)}`;
    expect(first).toStrictEqual({ summaryId });
    expect(second).toStrictEqual(first);
    await expect(call({ ...request, outcome: { ...request.outcome, resultRef: "changed" } })).rejects.toMatchObject(
      refused("IDEMPOTENCY_CONFLICT"),
    );
    await expect(call({ ...request, outcome: { variant: "cancelled", runId } })).rejects.toMatchObject(
      refused("IDEMPOTENCY_CONFLICT"),
    );
    expect(await contextActivities({ context, build: "another" })["context.recordSummary.v1"](request)).toStrictEqual(
      first,
    );

    const reader = await startRun(project, "next", { item: "writer" });
    const { entries } = await readRunEvidence(context, reader.fence, (value) => ({ value, labels: value.labels }));
    expect(entries.length).toBe(1);
    const [entry] = entries;
    expect(entry?.id).toBe(summaryId);
    expect(entry?.producer).toStrictEqual(project.actor);
    expect(entry?.provenanceRef).toBe(summaryId);
    expect(entry?.labels).toStrictEqual({
      untrusted: false,
      uSources: [],
      sensitive: true,
      sSources: ["item"],
    });
    expect(entry?.body).toStrictEqual({
      variant: "fact",
      factType: "run.outline",
      subjectId: runId,
      statement: "Run completed in 2 turns.",
      evidence: [],
    });
  });

  for (const [who, workspace] of [
    ["Writer", { writing: base }],
    ["Run", { baseRevision: base }],
  ] as const)
    it(`a result with a stored head names the commit and calls a ${who} by its launch`, async () => {
      const project = await openProject();
      const { projectId, context } = project;
      const run = await startRun(project, "build", workspace);
      const { runId } = run;
      const move = moves(project, runId);
      await move("provisioning", { type: "slots_granted" });
      await move("idle", { type: "sandbox_ready" });
      const resultRef = await checkpoint(project, move, run, "result", commit);
      await move("completed", { type: "task_result_submitted" });
      const call = contextActivities({ context, build: "worker" })["context.recordSummary.v1"];
      await call({ projectId, runId, outcome: { variant: "completed", runId, resultRef } });
      expect((await readLedger(context, 0, 100)).at(-1)?.body.statement).toBe(
        `${who} completed in 1 turn. Last recorded commit: ${commit}.`,
      );
    });

  it("a superseded run reports only the last committed workspace head", async () => {
    const project = await openProject();
    const { projectId, context } = project;
    const call = contextActivities({ context, build: "worker" })["context.recordSummary.v1"];
    for (const reset of [false, true]) {
      const run = await startRun(project, reset ? "reset" : "kept", { baseRevision: base });
      const { runId, assignmentId, fence } = run;
      const move = moves(project, runId);
      await move("provisioning", { type: "slots_granted" });
      await move("idle", { type: "sandbox_ready" });
      await checkpoint(project, move, run, "continue", commit);
      if (reset) {
        const logicalTurn = await reserveTurn(
          context,
          { projectId, assignmentId, fence, requestId: "reset" },
          testRunRules,
        );
        await checkpoint(project, move, { ...run, logicalTurn }, "continue");
      }
      await move("superseded", { type: "successor_started" });
      await fenceAttempt(context, { projectId, runId, variant: "successor", requestId: runId }, testRunRules);
      await expect(
        call({ projectId, runId, outcome: { variant: "superseded", runId, cause: "failover_decided" } }),
      ).rejects.toMatchObject(refused("invalid_request"));
      await call({
        projectId,
        runId,
        outcome: { variant: "superseded", runId, cause: "successor_started", successorRunId: aFence().runId },
      });
      const statement = (await readLedger(context, 0, 100)).at(-1)?.body.statement;
      expect(statement).toBe(
        reset
          ? "Run superseded in 2 turns. Reason: successor_started."
          : `Run superseded in 1 turn. Reason: successor_started. Last recorded commit: ${commit}.`,
      );
    }
  });

  it("a completed reviewer names the head under review without a verdict", async () => {
    const project = await openProject();
    const { projectId, context } = project;
    const head = "a".repeat(40);
    const run = await startRun(project, "review", { reviews: head });
    const { runId } = run;
    const move = moves(project, runId);
    await move("provisioning", { type: "slots_granted" });
    await move("idle", { type: "sandbox_ready" });
    const resultRef = await checkpoint(project, move, run);
    await move("completed", { type: "task_result_submitted" });
    const call = contextActivities({ context, build: "worker" })["context.recordSummary.v1"];
    await call({ projectId, runId, outcome: { variant: "completed", runId, resultRef } });
    const reader = await startRun(project, "next", { item: "review" });
    const evidence = await readRunEvidence(context, reader.fence, (value) => ({ value, labels: value.labels }));
    expect(evidence.entries[0]?.body.statement).toBe(`Reviewer completed in 1 turn. Head under review: ${head}.`);
    expect(!("runs" in evidence)).toBeTruthy();
  });

  it("a researcher is named by its launch", async () => {
    const project = await openProject();
    const { projectId, context } = project;
    const run = await startRun(project, "research", { research: "brief", baseRevision: base });
    const { runId } = run;
    const move = moves(project, runId);
    await move("provisioning", { type: "slots_granted" });
    await move("idle", { type: "sandbox_ready" });
    await checkpoint(project, move, run, "continue");
    await move("cancelled", { type: "run_cancelled" });
    const call = contextActivities({ context, build: "worker" })["context.recordSummary.v1"];
    await call({ projectId, runId, outcome: { variant: "cancelled", runId } });
    const statement = (await readLedger(context, 0, 100)).at(-1)?.body.statement;
    expect(statement).toBe("Researcher cancelled in 1 turn.");
  });

  it("outlines reject contradictory causes and use the failure reason that storage can prove", async () => {
    const project = await openProject();
    const { projectId, context } = project;
    const call = contextActivities({ context, build: "worker" })["context.recordSummary.v1"];
    const a = await startRun(project, "original");
    const first = moves(project, a.runId);
    await first("suspended", { type: "binding_exhausted" });
    await first("superseded", { type: "failover_decided" });
    const b = await startRun(project, "failover", { item: "original" });
    const second = moves(project, b.runId);
    await second("provisioning", { type: "slots_granted" });
    const request = {
      projectId,
      runId: b.runId,
      outcome: { variant: "failed", runId: b.runId, cause: "auth_isolation_unsupported" },
    } as const;
    await expect(call(request)).rejects.toMatchObject(refused("invalid_request"));
    // Control records a broader failure than the workflow returns.
    await second("failed", { type: "provision_failed" });
    await expect(
      call({ ...request, outcome: { ...request.outcome, cause: "recovery_exhausted" } }),
    ).rejects.toMatchObject(refused("invalid_request"));
    await call(request);
    await expect(
      call({ ...request, outcome: { ...request.outcome, cause: "provision_failed" } }),
    ).rejects.toMatchObject(refused("IDEMPOTENCY_CONFLICT"));
    await expect(
      call({
        projectId,
        runId: a.runId,
        outcome: { variant: "superseded", runId: a.runId, cause: "successor_started", successorRunId: b.runId },
      }),
    ).rejects.toMatchObject(refused("invalid_request"));
    await call({
      projectId,
      runId: a.runId,
      outcome: { variant: "superseded", runId: a.runId, cause: "failover_decided" },
    });
    const reader = await startRun(project, "next", { item: "original" });
    const { entries } = await readRunEvidence(context, reader.fence, (value) => ({ value, labels: value.labels }));
    expect(entries.map((e) => e.body.statement)).toStrictEqual([
      "Run failed in 0 turns. Reason: provision_failed.",
      "Run superseded in 0 turns. Reason: failover_decided.",
    ]);
  });

  it("a cancellation before the first attempt belongs only to its run", async () => {
    const project = await openProject();
    const { projectId, context } = project;
    const { runId } = aFence();
    await moves(project, runId)("cancelled", { type: "run_cancelled" });
    const call = contextActivities({ context, build: "worker" })["context.recordSummary.v1"];
    const { summaryId } = await call({ projectId, runId, outcome: { variant: "cancelled", runId } });
    expect(await readLedger(context, 1, 100)).toStrictEqual([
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
});
