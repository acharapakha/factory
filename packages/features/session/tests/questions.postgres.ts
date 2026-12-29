import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { type BoundBatch, type JournalRef, validateLogicalTurn } from "@acharapakha/factory-contracts";
import { digestBytes } from "@acharapakha/factory-contracts/digest";
import { deliveryTransition } from "@acharapakha/factory-domain/channel";
import { bindBatch, readTogether, recordSettingsLayer, reserveTurn } from "@acharapakha/factory-platform-db";
import { now, openOwner, openProject, startRun } from "@acharapakha/factory-platform-db/live-run";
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
import { streamText } from "./live-output.ts";

const objective = digestBytes(Buffer.from("objective"));

test("a project member cannot read spend directly through the session API", async (t) => {
  const { context } = await openProject(t);
  assert.equal(await projectSpend(context, { models: [], checkedOn: "2026-12-27" }), undefined);
});

// Why: these answers decide whether a turn starts, whether a lost turn counts as done and what a push may touch.
test("the live attempt gets the stored facts of its own run, and a replaced one gets nothing", async (t) => {
  const project = await openProject(t);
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
  assert.equal(await host.original({ ...lost, fence }), undefined);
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
  assert.deepEqual(await host.turn(other), execution);
  assert.deepEqual(await host.turn({ ...other, possiblySeen: true }), { ...execution, possiblySeen: true });
  const later = { ...logicalTurn, logicalTurnSeq: logicalTurn.logicalTurnSeq + 1 };
  assert.ok(validateLogicalTurn(later));
  const unrelated = { ...execution, logicalTurn: later };
  for (const ask of [host.turn, host.policy]) await assert.rejects(ask(unrelated), { code: "attempt_superseded" });
  const binding = {
    projectId,
    fence,
    assemblyDigest: receipt.assemblyDigest,
    tokenHash: digestBytes(Buffer.from(token)),
  };
  assert.equal(await host.binding(binding), "bound");
  assert.equal(await host.binding({ ...binding, tokenHash: objective }), "unbound");

  const raised = () =>
    asOwner("select count(*)::int as n from public.context_label_events where project_id=$1", [projectId]);
  const before = await raised();
  const first = await host.policy(execution);
  assert.equal(first.branch, `factory/${itemId}`);
  assert.ok(first.protectedPaths.includes(".github/**") && !first.protectedPaths.includes("secret/**"));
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
  assert.ok((await host.policy(execution)).protectedPaths.includes("secret/**"));
  assert.deepEqual(await host.staged(execution), []);
  assert.deepEqual(await raised(), before);

  const origin = { batchId: "batch", turnContentDigest: objective };
  assert.deepEqual(await host.original({ ...lost, fence }), origin);
  const next = await run.replace();
  await assert.rejects(host.original({ ...lost, fence }), { code: "attempt_superseded" });
  assert.equal(await host.binding(binding), "attempt_superseded");
  await assert.rejects(host.policy(execution), { code: "attempt_superseded" });
  await assert.rejects(host.turn(execution), { code: "attempt_superseded" });
  await assert.rejects(host.staged(execution), { code: "attempt_superseded" });
  // The next attempt looks for the journal of the one before it, and later for its own.
  assert.deepEqual(await host.original({ ...lost, fence: next }), origin);
  await run.resume(next);
  const adoption = { variant: "adopt_native_resume", turn: logicalTurn, priorFence: fence } as const;
  const { assignmentId } = run;
  await reserveTurn(context, { projectId, assignmentId, fence: next, requestId: "adopt", adoption }, testRunRules);
  assert.deepEqual(await host.original({ ...lost, originalAttemptId: next.attemptId, fence: next }), origin);
  await assert.rejects(
    host.original({ ...lost, originalAttemptId: aFence({ attemptId: "never" }).attemptId, fence: next }),
    {
      code: "attempt_superseded",
    },
  );

  // Each attempt used tokens of its own, also one that was replaced. A repeat adds nothing.
  const used = { runId: fence.runId, generation: fence.generation, turn: logicalTurn.logicalTurnSeq };
  const numbers = { newInputTokens: 15, cachedInputTokens: 1000, outputTokens: 20 };
  // Numbers for a turn that this attempt never held would stay and keep the right ones out.
  for (const wrong of [{ turn: used.turn + 1 }, { generation: next.generation + 1 }])
    await assert.rejects(host.used({ ...used, ...numbers, ...wrong }), { code: "attempt_superseded" });
  await assert.rejects(host.used({ ...used, ...numbers, cachedInputTokens: 1e10 + 1 }), { code: "invalid_request" });
  for (const cacheWriteTokens of [-1, 0.5, 16])
    await assert.rejects(host.used({ ...used, ...numbers, cacheWriteTokens }), { code: "invalid_request" });
  const split = { ...numbers, cacheWriteTokens: 8 };
  const attempts = () => readTogether(context, (read) => read.itemAttemptUsage(itemId));
  await host.used({ ...used, ...split });
  const receivedAt = (await attempts())[0]?.receivedAt;
  assert.ok(receivedAt instanceof Date);
  await host.used({ ...used, ...numbers, cacheWriteTokens: 0, outputTokens: 999 });
  const identity = {
    ...used,
    traversalId: run.assembly.traversalId,
    stageId: "build",
    review: false,
    provider: "local",
    model: "model",
  };
  assert.deepEqual(await attempts(), [
    { ...identity, counts: split, receivedAt },
    { ...identity, generation: next.generation, counts: null, receivedAt: null },
  ]);
  assert.equal(await readTogether(context, async (read) => (await read.itemUsage(itemId)).uncounted), 0);
  await host.used({ ...used, ...numbers, generation: next.generation });
  const laterReceipt = (await attempts())[1]?.receivedAt;
  assert.ok(laterReceipt instanceof Date);
  await host.used({ ...used, ...split, generation: next.generation, cachedInputTokens: 1e10 });
  assert.deepEqual(
    (await attempts()).map(({ counts }) => counts),
    [split, numbers],
  );
  await assert.rejects(host.used({ ...used, ...numbers, runId: aFence({ runId: "unknown" }).runId }));
  const usage = await readTogether(context, (read) => read.itemUsage(itemId));
  assert.deepEqual(
    [usage.turns, usage.uncounted, usage.attempts.map(({ generation, outputTokens }) => [generation, outputTokens])],
    [
      1,
      0,
      [
        [fence.generation, 20],
        [next.generation, 20],
      ],
    ],
  );

  // Give the adopting fence an assembly too, so it would be counted without the explicit exclusion.
  const third = await run.replace();
  assert.ok(!("refused" in (await run.resume(third))));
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
  assert.deepEqual(
    (await attempts()).map(({ generation }) => generation),
    [fence.generation, next.generation],
  );
  // Re-enter build with a different traversal, provider and model.
  const otherRun = await startRun(project, "two", { item: "one", provider: "other", model: "other-model" });
  assert.deepEqual(await attempts(), [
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
    assert.equal(await host.open({ projectId }), runs.length === 0, status);
    assert.deepEqual(await host.ended(asked), runs, status);
  }

  // The service may open both projects, and the runner of one still can't ask about the other.
  const wrong = hostStore({ db, principal: actor, projectId: (await openProject(t)).projectId });
  await assert.rejects(wrong.binding(binding), { code: "scope_mismatch" });
  await assert.rejects(wrong.ended(asked), { code: "scope_mismatch" });
  await assert.rejects(wrong.open({ projectId }), { code: "scope_mismatch" });
});

// Why: two projects can hold runs with the same run ID, and usage carries no project field. Each project's store must
// keep its own scope checks and record usage under its own project when served from one listener.
test("two projects with the same run ID route binding and usage to their own stores", async (t) => {
  const first = await openProject(t);
  const second = await openProject(t);
  const run1 = await startRun(first, "shared");
  const run2 = await startRun(second, "shared");
  assert.equal(run1.runId, run2.runId);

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
  t.after(() => server.close());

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

  assert.equal(await live1.binding(bind1), "bound");
  assert.equal(await live2.binding(bind2), "bound");
  await assert.rejects(live1.binding(bind2), { message: "no_live_answer" });
  await assert.rejects(liveAnswers({ url: server.url, key }).binding(bind1), { message: "no_live_answer" });

  const baseUsed = {
    runId: run1.runId,
    generation: run1.fence.generation,
    turn: run1.logicalTurn.logicalTurnSeq,
    newInputTokens: 10,
    cachedInputTokens: 100,
  };
  assert.equal(await live1.used({ ...baseUsed, outputTokens: 20 }), true);
  assert.equal(await live2.used({ ...baseUsed, outputTokens: 77 }), true);

  const usage1 = await readTogether(first.context, (read) => read.itemUsage(run1.itemId));
  const usage2 = await readTogether(second.context, (read) => read.itemUsage(run2.itemId));
  assert.deepEqual(
    usage1.attempts.map(({ outputTokens }) => outputTokens),
    [20],
  );
  assert.deepEqual(
    usage2.attempts.map(({ outputTokens }) => outputTokens),
    [77],
  );
});

// Why: a checkpoint from before the upgrade can arrive again. Its time and split are still unknown.
test("an older report keeps its totals and gets no detail on retry", async (t) => {
  const project = await openProject(t);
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
  assert.deepEqual(totals.attempts, [{ ...key, ...original }]);
  const [attempt] = await readTogether(context, (read) => read.itemAttemptUsage(itemId));
  assert.deepEqual(attempt?.counts, original);
  assert.equal(attempt?.receivedAt, null);
});

// A replacement must cut off live rows immediately. Timing still belongs to the attempt that did the work.
test("only the current reservation can publish activity, but a replaced attempt can finish reporting timing", async (t) => {
  const project = await openProject(t);
  const { projectId, db, actor, asOwner } = project;
  const { runId, logicalTurn, fence, replace } = await startRun(project, "watch");
  const activity = activityBuffer();
  const store = hostStore({ db, principal: actor, projectId, activity });
  const key = randomBytes(32).toString("base64url");
  const server = await serveHostQuestions(new Map([[projectId, store]]), key);
  t.after(() => server.close());
  const live = liveAnswers({ url: server.url, projectId, key });
  const batch = { logicalTurn, fence, startedAtMs: 100, role: "writer" as const, batch: 1, rows: [] };
  const stale = { message: "attempt_superseded" };
  await assert.rejects(live.activity(batch), stale);
  const running = (turn: typeof logicalTurn) =>
    asOwner("update public.run_fences set run_state=$2 where run_id=$1", [
      runId,
      JSON.stringify({ tag: "in_turn", runId, attachActive: false, turn }),
    ]);
  const other = { ...logicalTurn, logicalTurnSeq: 99 };
  assert.ok(validateLogicalTurn(other));
  await running(other);
  await assert.rejects(live.activity(batch), stale);
  await assert.rejects(live.activity({ ...batch, logicalTurn: other }), stale);
  await running(logicalTurn);
  await assert.rejects(live.activity({ ...batch, fence: aFence({ runId, attemptId: "another" }) }), stale);
  assert.equal(activity.read(batch), undefined);
  assert.equal(await live.activity(batch), true);
  assert.equal(activity.read(batch)?.freshness, "running");
  const next = await replace();
  await assert.rejects(live.activity({ ...batch, batch: 2 }), stale);
  await assert.rejects(live.activity({ ...batch, fence: next }), stale);
  const sample = { logicalTurn, fence, startMs: 105, endMs: 190, toolMs: 42, callCount: 2, incomplete: true };
  await assert.rejects(live.timing({ ...sample, fence: next }), stale);
  assert.equal(await live.timing(sample), true);
  assert.deepEqual(
    await asOwner("select attempt_id, tool_ms::int, incomplete from public.turn_timing where run_id=$1", [runId]),
    [{ attempt_id: fence.attemptId, tool_ms: 42, incomplete: true }],
  );
});

// The runtime is a stand-in. The host, worker, question, live reservation and owner read are real.
test("only the owner's current execution can publish and show agent text", { timeout: 30_000 }, async (t) => {
  const project = await openProject(t);
  const { projectId, db, actor, asOwner } = project;
  const owner = await openOwner(project);
  const { runId, logicalTurn, fence, replace } = await startRun(project, "output");
  const output = outputBuffer();
  const store = hostStore({ db, principal: actor, projectId, output });
  const put = store.output;
  assert.ok(put);
  const text = "I will look at the tests.";
  const update = { logicalTurn, fence, state: "text" as const, message: { sequence: 2, at: now, text, cut: false } };
  await assert.rejects(put(update), { code: "attempt_superseded" });
  await asOwner("update public.run_fences set run_state=$2 where run_id=$1", [
    runId,
    JSON.stringify({ tag: "in_turn", runId, attachActive: false, turn: logicalTurn }),
  ]);
  const published = Promise.withResolvers<void>();
  const f = await streamText(
    t,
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
  assert.equal(await readRunOutput(project.context, runId, output), undefined);
  const read = () => readRunOutput(owner.context, runId, output);
  assert.deepEqual(
    (await read())?.messages.map((m) => m.text),
    [text],
  );
  await replace();
  await assert.rejects(put(update), { code: "attempt_superseded" });
  assert.equal(output.read(projectId, runId, update).messages.length, 1);
  assert.deepEqual((await read())?.messages, []);
  assert.equal(output.read(projectId, runId, update).state, "none");
  f.finish();
  assert.equal((await running).variant, "completed");
});
