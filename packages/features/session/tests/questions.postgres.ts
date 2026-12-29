import { afterEach, describe, expect, it } from "bun:test";
import { randomBytes } from "node:crypto";
import { type BoundBatch, type JournalRef, validateLogicalTurn } from "@acharapakha/factory-contracts";
import { digestBytes } from "@acharapakha/factory-contracts/digest";
import { deliveryTransition } from "@acharapakha/factory-domain/channel";
import { bindBatch, readTogether, recordSettingsLayer, reserveTurn } from "@acharapakha/factory-platform-db";
import { closeLiveProjects, now, openOwner, openProject, startRun } from "@acharapakha/factory-platform-db/live-run";
import { aFence, testRunRules } from "@acharapakha/factory-testkit";
import { liveAnswers } from "../src/activities/host/index.ts";
import {
  activityBuffer,
  hostStore,
  outputBuffer,
  projectSpend,
  readRunOutput,
  serveHostQuestions,
} from "../src/api/index.ts";
import { execution } from "./host-fixture.ts";
import { closeLiveOutputs, streamText } from "./live-output.ts";

const objective = digestBytes(Buffer.from("objective"));

describe("questions", () => {
  let cleanups = new AsyncDisposableStack();
  afterEach(async () => {
    const pending = cleanups.move();
    cleanups = new AsyncDisposableStack();
    await pending.disposeAsync();
  });
  afterEach(closeLiveOutputs);
  afterEach(closeLiveProjects);
  it("a project member cannot read spend directly through the session API", async () => {
    const { context } = await openProject();
    expect(await projectSpend(context, { models: [], checkedOn: "2026-12-27" })).toBe(undefined);
  });

  // Why: these answers decide whether a turn starts, whether a lost turn counts as done and what a push may touch.
  it("the live attempt gets the stored facts of its own run, and a replaced one gets nothing", async () => {
    const project = await openProject();
    const { projectId, context, db, actor, asOwner } = project;
    const run = await startRun(project, "one");
    const { fence, logicalTurn, receipt, token, itemId } = run;
    const host = hostStore({ db, principal: actor, projectId });
    const batch = {
      variant: "objective_only",
      batchId: "batch",
      logicalTurn,
      objectiveRef: "objective",
      possiblySeen: false,
      refused: [],
    } satisfies BoundBatch;
    const lost = { projectId, runId: fence.runId, logicalTurn, originalAttemptId: fence.attemptId };
    expect(await host.original({ ...lost, fence })).toBe(undefined);
    await bindBatch(context, { logicalTurn, fence }, batch, { deliveryTransition }, objective);
    const execution = {
      logicalTurn,
      fence,
      batchId: "batch",
      objectiveRef: "objective",
      deliveryIds: [],
      turnContentDigest: objective,
      possiblySeen: false,
      abandonedStagedRequests: [],
    };
    // Whatever the question says, the answer is what was reserved. Only a possible disclosure can be added.
    const other = {
      ...execution,
      batchId: "other",
      objectiveRef: "other",
      turnContentDigest: digestBytes(Buffer.from("x")),
    };
    expect(await host.turn(other)).toStrictEqual(execution);
    expect(await host.turn({ ...other, possiblySeen: true })).toStrictEqual({ ...execution, possiblySeen: true });
    const later = { ...logicalTurn, logicalTurnSeq: logicalTurn.logicalTurnSeq + 1 };
    if (!validateLogicalTurn(later)) expect.unreachable();
    const unrelated = { ...execution, logicalTurn: later };
    for (const ask of [host.turn, host.policy])
      await expect(ask(unrelated)).rejects.toMatchObject({ code: "attempt_superseded" });
    const binding = {
      projectId,
      fence,
      assemblyDigest: receipt.assemblyDigest,
      tokenHash: digestBytes(Buffer.from(token)),
    };
    expect(await host.binding(binding)).toBe("bound");
    expect(await host.binding({ ...binding, tokenHash: objective })).toBe("unbound");

    const raised = () =>
      asOwner("select count(*)::int as n from public.context_label_events where project_id=$1", [projectId]);
    const before = await raised();
    const first = await host.policy(execution);
    expect(first.branch).toBe(`factory/${itemId}`);
    if (!(first.protectedPaths.includes(".github/**") && !first.protectedPaths.includes("secret/**")))
      expect.unreachable();
    await recordSettingsLayer(
      context,
      { workflowId: "protect", effectSeq: 0 },
      {
        layer: "project",
        subjectId: projectId,
        values: { "policy.protected_paths": ["secret/**"] },
        expectedRevision: 0,
        effectiveFrom: now,
      },
    );
    if (!(await host.policy(execution)).protectedPaths.includes("secret/**")) expect.unreachable();
    expect(await host.staged(execution)).toStrictEqual([]);
    expect(await raised()).toStrictEqual(before);

    const origin = { batchId: "batch", turnContentDigest: objective };
    expect(await host.original({ ...lost, fence })).toStrictEqual(origin);
    const next = await run.replace();
    await expect(host.original({ ...lost, fence })).rejects.toMatchObject({ code: "attempt_superseded" });
    expect(await host.binding(binding)).toBe("attempt_superseded");
    await expect(host.policy(execution)).rejects.toMatchObject({ code: "attempt_superseded" });
    await expect(host.turn(execution)).rejects.toMatchObject({ code: "attempt_superseded" });
    await expect(host.staged(execution)).rejects.toMatchObject({ code: "attempt_superseded" });
    // The next attempt looks for the journal of the one before it, and later for its own.
    expect(await host.original({ ...lost, fence: next })).toStrictEqual(origin);
    await run.resume(next);
    const adoption = { variant: "adopt_native_resume", turn: logicalTurn, priorFence: fence } as const;
    const { assignmentId } = run;
    await reserveTurn(context, { projectId, assignmentId, fence: next, requestId: "adopt", adoption }, testRunRules);
    expect(await host.original({ ...lost, originalAttemptId: next.attemptId, fence: next })).toStrictEqual(origin);
    await expect(
      host.original({ ...lost, originalAttemptId: aFence({ attemptId: "never" }).attemptId, fence: next }),
    ).rejects.toMatchObject({
      code: "attempt_superseded",
    });

    // Each attempt used tokens of its own, also one that was replaced. A repeat adds nothing.
    const used = { runId: fence.runId, generation: fence.generation, turn: logicalTurn.logicalTurnSeq };
    const numbers = { newInputTokens: 15, cachedInputTokens: 1000, outputTokens: 20 };
    // Numbers for a turn that this attempt never held would stay and keep the right ones out.
    for (const wrong of [{ turn: used.turn + 1 }, { generation: next.generation + 1 }])
      await expect(host.used({ ...used, ...numbers, ...wrong })).rejects.toMatchObject({ code: "attempt_superseded" });
    await expect(host.used({ ...used, ...numbers, cachedInputTokens: 1e10 + 1 })).rejects.toMatchObject({
      code: "invalid_request",
    });
    for (const cacheWriteTokens of [-1, 0.5, 16])
      await expect(host.used({ ...used, ...numbers, cacheWriteTokens })).rejects.toMatchObject({
        code: "invalid_request",
      });
    const split = { ...numbers, cacheWriteTokens: 8 };
    const attempts = () => readTogether(context, (read) => read.itemAttemptUsage(itemId));
    await host.used({ ...used, ...split });
    const receivedAt = (await attempts())[0]?.receivedAt;
    if (!(receivedAt instanceof Date)) expect.unreachable();
    await host.used({ ...used, ...numbers, cacheWriteTokens: 0, outputTokens: 999 });
    const identity = {
      ...used,
      traversalId: run.assembly.traversalId,
      stageId: "build",
      review: false,
      provider: "local",
      model: "model",
    };
    expect(await attempts()).toStrictEqual([
      { ...identity, counts: split, receivedAt },
      { ...identity, generation: next.generation, counts: null, receivedAt: null },
    ]);
    expect(await readTogether(context, async (read) => (await read.itemUsage(itemId)).uncounted)).toBe(0);
    await host.used({ ...used, ...numbers, generation: next.generation });
    const laterReceipt = (await attempts())[1]?.receivedAt;
    if (!(laterReceipt instanceof Date)) expect.unreachable();
    await host.used({ ...used, ...split, generation: next.generation, cachedInputTokens: 1e10 });
    expect((await attempts()).map(({ counts }) => counts)).toStrictEqual([split, numbers]);
    await expect(host.used({ ...used, ...numbers, runId: aFence({ runId: "unknown" }).runId })).rejects.toThrow();
    const usage = await readTogether(context, (read) => read.itemUsage(itemId));
    expect([
      usage.turns,
      usage.uncounted,
      usage.attempts.map(({ generation, outputTokens }) => [generation, outputTokens]),
    ]).toStrictEqual([
      1,
      0,
      [
        [fence.generation, 20],
        [next.generation, 20],
      ],
    ]);

    // Give the adopting fence an assembly too, so it would be counted without the explicit exclusion.
    const third = await run.replace();
    if ("refused" in (await run.resume(third))) expect.unreachable();
    const journalRef = "sealed-journal";
    const journal: JournalRef = {
      variant: "found",
      projectId,
      runId: fence.runId,
      logicalTurn,
      fence: next,
      batchId: batch.batchId,
      phase: "completed",
      journalId: journalRef,
      digest: objective,
      result: {
        variant: "completed",
        logicalTurn,
        fence: next,
        journalRef,
        journalDigest: objective,
        consumedDeliveryIds: [],
        stagedRequests: [],
        failureObservations: [],
        stopReason: "end",
        turnOutcome: "continue",
        usageRef: "usage",
      },
    };
    await reserveTurn(
      context,
      {
        projectId,
        assignmentId,
        fence: third,
        requestId: "adopt-sealed",
        adoption: {
          variant: "adopt_completed_journal",
          turn: logicalTurn,
          priorFence: next,
          journalDigest: journal.digest,
        },
      },
      testRunRules,
      journal,
    );
    expect((await attempts()).map(({ generation }) => generation)).toStrictEqual([fence.generation, next.generation]);
    // Re-enter build with a different traversal, provider and model.
    const otherRun = await startRun(project, "two", { item: "one", provider: "other", model: "other-model" });
    expect(await attempts()).toStrictEqual([
      { ...identity, stageId: null, counts: split, receivedAt },
      { ...identity, stageId: null, generation: next.generation, counts: numbers, receivedAt: laterReceipt },
      {
        runId: otherRun.runId,
        turn: otherRun.logicalTurn.logicalTurnSeq,
        generation: otherRun.fence.generation,
        traversalId: otherRun.assembly.traversalId,
        stageId: "build",
        review: false,
        provider: "other",
        model: "other-model",
        counts: null,
        receivedAt: null,
      },
    ]);

    // A stopping item may still push, so what its runs left has to stay.
    const asked = { projectId, runIds: [fence.runId, aFence({ runId: "unknown" }).runId] };
    const setStatus = (status: string) =>
      asOwner("update public.items_projection set status=$2 where item_id=$1", [itemId, status]);
    for (const [status, runs] of [
      ["running", []],
      ["stopping", []],
      ["failed", [fence.runId]],
      ["closed", [fence.runId]],
    ] as const) {
      await setStatus(status);
      expect(await host.open({ projectId }), status).toBe(runs.length === 0);
      expect(await host.ended(asked), status).toStrictEqual(runs);
    }

    // The service may open both projects, and the runner of one still can't ask about the other.
    const wrong = hostStore({ db, principal: actor, projectId: (await openProject()).projectId });
    await expect(wrong.binding(binding)).rejects.toMatchObject({ code: "scope_mismatch" });
    await expect(wrong.ended(asked)).rejects.toMatchObject({ code: "scope_mismatch" });
    await expect(wrong.open({ projectId })).rejects.toMatchObject({ code: "scope_mismatch" });
  });

  // Why: two projects can hold runs with the same run ID, and usage carries no project field. Each project's store must
  // keep its own scope checks and record usage under its own project when served from one listener.
  it("two projects with the same run ID route binding and usage to their own stores", async () => {
    const first = await openProject();
    const second = await openProject();
    const run1 = await startRun(first, "shared");
    const run2 = await startRun(second, "shared");
    expect(run1.runId).toBe(run2.runId);

    const key = randomBytes(32).toString("base64url");
    const store1 = hostStore({ db: first.db, principal: first.actor, projectId: first.projectId });
    const store2 = hostStore({ db: second.db, principal: second.actor, projectId: second.projectId });
    const server = await serveHostQuestions(
      new Map([
        [first.projectId, store1],
        [second.projectId, store2],
      ]),
      key,
    );
    cleanups.defer(() => server.close());

    const live1 = liveAnswers({ url: server.url, key, projectId: first.projectId });
    const live2 = liveAnswers({ url: server.url, key, projectId: second.projectId });
    const bind1 = {
      projectId: first.projectId,
      fence: run1.fence,
      assemblyDigest: run1.receipt.assemblyDigest,
      tokenHash: digestBytes(Buffer.from(run1.token)),
    };
    const bind2 = {
      projectId: second.projectId,
      fence: run2.fence,
      assemblyDigest: run2.receipt.assemblyDigest,
      tokenHash: digestBytes(Buffer.from(run2.token)),
    };

    expect(await live1.binding(bind1)).toBe("bound");
    expect(await live2.binding(bind2)).toBe("bound");
    await expect(live1.binding(bind2)).rejects.toMatchObject({ message: "no_live_answer" });
    await expect(liveAnswers({ url: server.url, key }).binding(bind1)).rejects.toMatchObject({
      message: "no_live_answer",
    });

    const baseUsed = {
      runId: run1.runId,
      generation: run1.fence.generation,
      turn: run1.logicalTurn.logicalTurnSeq,
      newInputTokens: 10,
      cachedInputTokens: 100,
    };
    expect(await live1.used({ ...baseUsed, outputTokens: 20 })).toBe(true);
    expect(await live2.used({ ...baseUsed, outputTokens: 77 })).toBe(true);

    const usage1 = await readTogether(first.context, (read) => read.itemUsage(run1.itemId));
    const usage2 = await readTogether(second.context, (read) => read.itemUsage(run2.itemId));
    expect(usage1.attempts.map(({ outputTokens }) => outputTokens)).toStrictEqual([20]);
    expect(usage2.attempts.map(({ outputTokens }) => outputTokens)).toStrictEqual([77]);
  });

  // Why: a checkpoint from before the upgrade can arrive again. Its time and split are still unknown.
  it("an older report keeps its totals and gets no detail on retry", async () => {
    const project = await openProject();
    const { projectId, context, asOwner, actor, db } = project;
    const { runId, fence, logicalTurn, itemId } = await startRun(project, "old");
    const key = { runId, generation: fence.generation, turn: logicalTurn.logicalTurnSeq };
    await asOwner("insert into public.turn_usage values ($1,$2,$3,$4,15,1000,20)", [
      projectId,
      runId,
      key.generation,
      key.turn,
    ]);
    const host = hostStore({ db, principal: actor, projectId });
    await host.used({ ...key, newInputTokens: 30, cachedInputTokens: 40, outputTokens: 50, cacheWriteTokens: 0 });
    const original = { newInputTokens: 15, cachedInputTokens: 1000, outputTokens: 20 };
    const totals = await readTogether(context, (read) => read.itemUsage(itemId));
    expect(totals.attempts).toStrictEqual([{ ...key, ...original }]);
    const [attempt] = await readTogether(context, (read) => read.itemAttemptUsage(itemId));
    expect(attempt?.counts).toStrictEqual(original);
    if (attempt?.receivedAt !== null) expect.unreachable();
  });

  // A replacement must cut off live rows immediately. Timing still belongs to the attempt that did the work.
  it("only the current reservation can publish activity, but a replaced attempt can finish reporting timing", async () => {
    const project = await openProject();
    const { projectId, db, actor, asOwner } = project;
    const { runId, logicalTurn, fence, replace } = await startRun(project, "watch");
    const activity = activityBuffer();
    const store = hostStore({ db, principal: actor, projectId, activity });
    const key = randomBytes(32).toString("base64url");
    const server = await serveHostQuestions(new Map([[projectId, store]]), key);
    cleanups.defer(() => server.close());
    const live = liveAnswers({ url: server.url, projectId, key });
    const batch = { logicalTurn, fence, startedAtMs: 100, role: "writer" as const, batch: 1, rows: [] };
    const stale = { message: "attempt_superseded" };
    await expect(live.activity(batch)).rejects.toMatchObject(stale);
    const running = (turn: typeof logicalTurn) =>
      asOwner("update public.run_fences set run_state=$2 where run_id=$1", [
        runId,
        JSON.stringify({ tag: "in_turn", runId, attachActive: false, turn }),
      ]);
    const other = { ...logicalTurn, logicalTurnSeq: 99 };
    if (!validateLogicalTurn(other)) expect.unreachable();
    await running(other);
    await expect(live.activity(batch)).rejects.toMatchObject(stale);
    await expect(live.activity({ ...batch, logicalTurn: other })).rejects.toMatchObject(stale);
    await running(logicalTurn);
    await expect(live.activity({ ...batch, fence: aFence({ runId, attemptId: "another" }) })).rejects.toMatchObject(
      stale,
    );
    expect(activity.read(batch)).toBe(undefined);
    expect(await live.activity(batch)).toBe(true);
    if (activity.read(batch)?.freshness !== "running") expect.unreachable();
    const next = await replace();
    await expect(live.activity({ ...batch, batch: 2 })).rejects.toMatchObject(stale);
    await expect(live.activity({ ...batch, fence: next })).rejects.toMatchObject(stale);
    const sample = { logicalTurn, fence, startMs: 105, endMs: 190, toolMs: 42, callCount: 2, incomplete: true };
    await expect(live.timing({ ...sample, fence: next })).rejects.toMatchObject(stale);
    expect(await live.timing(sample)).toBe(true);
    expect(
      await asOwner("select attempt_id, tool_ms::int, incomplete from public.turn_timing where run_id=$1", [runId]),
    ).toStrictEqual([{ attempt_id: fence.attemptId, tool_ms: 42, incomplete: true }]);
  });

  // The runtime is a stand-in. The host, worker, question, live reservation and owner read are real.
  it("only the owner's current execution can publish and show agent text", async () => {
    const project = await openProject();
    const { projectId, db, actor, asOwner } = project;
    const owner = await openOwner(project);
    const { runId, logicalTurn, fence, replace } = await startRun(project, "output");
    const output = outputBuffer();
    const store = hostStore({ db, principal: actor, projectId, output });
    const put = store.output;
    if (!put) expect.unreachable();
    const text = "I will look at the tests.";
    const update = { logicalTurn, fence, state: "text" as const, message: { sequence: 2, at: now, text, cut: false } };
    await expect(put(update)).rejects.toMatchObject({ code: "attempt_superseded" });
    await asOwner("update public.run_fences set run_state=$2 where run_id=$1", [
      runId,
      JSON.stringify({ tag: "in_turn", runId, attachActive: false, turn: logicalTurn }),
    ]);
    const published = Promise.withResolvers<void>();
    const f = await streamText(
      {
        ...store,
        async output(sample) {
          await put(sample);
          published.resolve();
          return true;
        },
      },
      [[text]],
      { ...execution, logicalTurn, fence },
    );
    const running = f.run();
    await published.promise;
    expect(await readRunOutput(project.context, runId, output)).toBe(undefined);
    const read = () => readRunOutput(owner.context, runId, output);
    expect((await read())?.messages.map((m) => m.text)).toStrictEqual([text]);
    await replace();
    await expect(put(update)).rejects.toMatchObject({ code: "attempt_superseded" });
    if (output.read(projectId, runId, update).messages.length !== 1) expect.unreachable();
    expect((await read())?.messages).toStrictEqual([]);
    if (output.read(projectId, runId, update).state !== "none") expect.unreachable();
    f.finish();
    if ((await running).variant !== "completed") expect.unreachable();
  }, 30_000);
});
