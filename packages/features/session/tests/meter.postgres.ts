import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import type { SettingsValues } from "@acharapakha/factory-contracts";
import { decideTurnSpend } from "@acharapakha/factory-domain/usage";
import {
  abandonTurn,
  recordSnapshot,
  recordTurnAdmission,
  recordTurnUsage,
  reserveTurn,
} from "@acharapakha/factory-platform-db";
import { clean, type LiveProject, now, openProject, startRun } from "@acharapakha/factory-platform-db/live-run";
import { resolveTestSettings, testRunRules } from "@acharapakha/factory-testkit";
import { operatorClient } from "@acharapakha/factory-testkit/postgres";

type Cap = SettingsValues["spend.hard_cap"];
const tokens = (limit: number): Cap => ({ variant: "tokens", limit });
const money = (amount: string, currency = "USD"): Cap => ({ variant: "money", limit: { amount, currency } });
const model = "claude-sonnet-5-6";
const modelPrices = [{ provider: "claude", model, rates: ["2", "2.50", "4", "0.10", "10"] }] as const;
const decide: Parameters<typeof recordTurnAdmission>[2] = (proposal, earlier) =>
  decideTurnSpend(proposal, earlier, modelPrices);

async function turn(
  project: LiveProject,
  name: string,
  cap: Cap,
  proposed = model,
  item = "one",
  { provider = "claude", assignment = name } = {},
) {
  const { projectId, context } = project;
  const { logicalTurn, fence, assembly, replace } = await startRun(project, name, {
    item,
    traversal: item,
    assignment,
    provider,
    model: proposed,
  });
  const snapshot = async (value: Cap, effectSeq: number) => {
    const { snapshotRef } = await recordSnapshot(
      context,
      {
        workflowId: name,
        effectSeq,
        machineId: assembly.machineId,
        resolvedAt: now,
        labels: clean,
        provenanceRef: "settings",
      },
      { scope: { projectId }, applyPoint: "next_turn" },
      () => resolveTestSettings({ project: { revision: 1, values: { "spend.hard_cap": value } } }),
    );
    return snapshotRef;
  };
  const request = { logicalTurn, fence, projectId, snapshotRef: await snapshot(cap, 1) };
  return {
    request,
    replace,
    snapshot,
    admit: () => recordTurnAdmission(context, request, decide),
    report: (newInputTokens: number, cacheWriteTokens?: number) =>
      recordTurnUsage(context, {
        runId: fence.runId,
        generation: fence.generation,
        turn: logicalTurn.logicalTurnSeq,
        newInputTokens,
        ...(cacheWriteTokens !== undefined && { cacheWriteTokens }),
        cachedInputTokens: 2,
        outputTokens: 1,
      }),
  };
}

test("concurrent runs share one allowance and replay their decisions after a late report", async (t) => {
  const project = await openProject(t);
  const a = await turn(project, "a", tokens(10));
  const b = await turn(project, "b", tokens(10));
  // Hold the foreign key check at insert until all three callers are waiting, directly or indirectly.
  const owner = await operatorClient();
  t.after(() => owner.end());
  await owner.query("begin");
  await owner.query(`set local app.project_id='${project.projectId}'`);
  await owner.query("select from public.settings_snapshots for update");
  const release = async () => {
    const waiting = `with recursive behind(pid) as (select pg_backend_pid() union
      select l.pid from pg_locks l join behind b on b.pid=any(pg_blocking_pids(l.pid)) where not l.granted)
      select count(*)::int-1 as n from behind`;
    for (const deadline = Date.now() + 3500; (await owner.query(waiting)).rows[0]?.n !== 3; ) {
      assert.ok(Date.now() < deadline, "the admissions did not overlap");
      await sleep(5);
    }
    await owner.query("rollback");
  };
  const [first, second, duplicate] = await Promise.all([a.admit(), b.admit(), a.admit(), release()]);
  assert.deepEqual(first, duplicate);
  assert.deepEqual([first.decision, second.decision].sort(), ["allow", "spend_unknown"]);
  const admitted = first.decision === "allow" ? a : b;
  await admitted.report(6);
  assert.deepEqual(await a.admit(), first);
  assert.deepEqual(await b.admit(), second);
  const next = await turn(project, "next", tokens(10));
  assert.equal((await next.admit()).decision, "allow");
  await next.report(1);
  const review = await turn(project, "review", tokens(13));
  assert.equal((await review.admit()).decision, "spend_limit");
  const restart = await turn(project, "restart", tokens(1), model, "two");
  assert.equal((await restart.admit()).decision, "allow");
});

// A provider switch starts another run on the same assignment. It cannot reset the item's spending.
for (const reported of [true, false])
  test(`a replacement provider inherits ${reported ? "spent tokens" : "a missing report"} after failover`, async (t) => {
    const project = await openProject(t);
    const cap = tokens(10);
    const prior = await turn(project, "first", cap);
    assert.equal((await prior.admit()).decision, "allow");
    if (reported) await prior.report(7); // Seven new inputs, two cached inputs and one output.
    const { logicalTurn, fence } = prior.request;
    const handoff = { logicalTurn, fence, event: "failover_fresh_session" } as const;
    await assert.rejects(abandonTurn(project.context, { ...handoff, notLaunched: true }, testRunRules), {
      code: "invalid_request",
    });
    await abandonTurn(project.context, handoff, testRunRules);
    const next = await turn(project, "second", cap, "gpt-5", "one", {
      provider: "codex",
      assignment: logicalTurn.assignmentId,
    });
    assert.equal((await next.admit()).decision, reported ? "spend_limit" : "spend_unknown");
  });

// Why: its program can end without a sum, and then the connector reports nothing. No run may go on uncounted.
test("an Antigravity turn counts by its report, and without one the ticket stops", async (t) => {
  const project = await openProject(t);
  const agy = async (name: string, cap: Cap, item: string) =>
    turn(project, name, cap, "gemini-4-hydrogen-low", item, { provider: "agy" });
  const reported = await agy("reported", tokens(10), "one");
  assert.equal((await reported.admit()).decision, "allow");
  await reported.report(6); // Nine tokens with the cached input and the output.
  const under = await agy("under", tokens(10), "one");
  assert.equal((await under.admit()).decision, "allow");
  await under.report(1);
  assert.equal((await (await agy("over", tokens(10), "one")).admit()).decision, "spend_limit");
  const silent = await agy("silent", tokens(10), "two");
  assert.equal((await silent.admit()).decision, "allow");
  assert.equal((await (await agy("after", tokens(10), "two")).admit()).decision, "spend_unknown");
  // A rate limit before the first answer reports zeros. That is a report and no gap.
  const limited = await agy("limited", tokens(10), "four");
  assert.equal((await limited.admit()).decision, "allow");
  const { fence, logicalTurn } = limited.request;
  await recordTurnUsage(project.context, {
    runId: fence.runId,
    generation: fence.generation,
    turn: logicalTurn.logicalTurnSeq,
    newInputTokens: 0,
    cachedInputTokens: 0,
    outputTokens: 0,
  });
  assert.equal((await (await agy("again", tokens(10), "four")).admit()).decision, "allow");
  // The price list has no model of this provider.
  assert.equal((await (await agy("priced", money("1"), "three")).admit()).decision, "spend_unknown");
});

test("only the live reservation and the original settings snapshot can repeat an admission", async (t) => {
  const project = await openProject(t);
  const a = await turn(project, "writer", tokens(10));
  const { logicalTurn, fence, snapshotRef } = a.request;
  const changed = await a.snapshot(tokens(1), 2);
  assert.ok(changed.digest);
  await assert.rejects(
    recordTurnAdmission(
      project.context,
      { ...a.request, snapshotRef: { ...snapshotRef, digest: changed.digest } },
      decide,
    ),
    { code: "invalid_request" },
  );
  assert.deepEqual(await a.admit(), { logicalTurn, fence, decision: "allow" });
  await assert.rejects(recordTurnAdmission(project.context, { ...a.request, snapshotRef: changed }, decide), {
    code: "IDEMPOTENCY_CONFLICT",
  });
  await a.replace();
  await assert.rejects(a.admit(), { code: "attempt_superseded" });
  const b = await turn(project, "abandoned", { variant: "off" });
  await abandonTurn(
    project.context,
    { logicalTurn: b.request.logicalTurn, fence: b.request.fence, event: "stop_or_cancel" },
    testRunRules,
  );
  await assert.rejects(b.admit(), { code: "attempt_superseded" });
});

test("an ended run cannot repeat an admission even while its fence and reservation are live", async (t) => {
  const project = await openProject(t);
  const run = await turn(project, "ended", tokens(10));
  assert.equal((await run.admit()).decision, "allow");
  await project.asOwner(
    `update public.run_fences set run_state=jsonb_set(run_state,'{tag}','"completed"') where run_id=$1`,
    [run.request.fence.runId],
  );
  await assert.rejects(run.admit(), { code: "attempt_superseded" });
});

test("money uses exact stored counts, bounding unsplit input and charging cache writes once", async (t) => {
  const project = await openProject(t);
  const prior = await turn(project, "prior", { variant: "off" });
  await prior.report(2);
  // Two unsplit inputs at the write rate, two reads and one output.
  const atBound = await turn(project, "bound", money("0.0000182"));
  assert.equal((await atBound.admit()).decision, "spend_limit");
  const below = await turn(project, "below", money("0.0000183"));
  assert.equal((await below.admit()).decision, "allow");
  await below.report(2, 1);
  const equal = await turn(project, "equal", money("0.0000344"));
  assert.equal((await equal.admit()).decision, "spend_limit");
  const more = await turn(project, "more", money("0.0000345"));
  assert.equal((await more.admit()).decision, "allow");
});

test("unpriced models block money only, and invalid effective limits refuse work", async (t) => {
  const project = await openProject(t);
  const check = async (name: string, cap: Cap, proposed = model) => {
    const run = await turn(project, name, cap, proposed);
    return (await run.admit()).decision;
  };
  assert.equal(await check("unknown", money("1"), "unlisted"), "spend_unknown");
  assert.equal(await check("currency", money("1", "EUR")), "spend_unknown");
  assert.equal(await check("zero", money("0")), "spend_unknown");
  const prior = await turn(project, "prior", tokens(5), "unlisted");
  assert.equal((await prior.admit()).decision, "allow");
  await prior.report(1);
  assert.equal(await check("priced", money("1")), "spend_unknown");
  assert.equal(await check("token", tokens(4)), "spend_limit");
  assert.equal(await check("under", tokens(5)), "allow");
});

test("a missing report blocks a money cap until non-launch is proven, and a real report still counts", async (t) => {
  const project = await openProject(t);
  const prior = await turn(project, "prior", money("1"));
  assert.equal((await prior.admit()).decision, "allow");
  await prior.replace();
  const waiting = await turn(project, "waiting", money("1"));
  assert.equal((await waiting.admit()).decision, "spend_unknown");
  const { logicalTurn, fence } = prior.request;
  await abandonTurn(
    project.context,
    { logicalTurn, fence, event: "nothing_presented", notLaunched: true },
    testRunRules,
  );
  const next = await turn(project, "next", money("1"));
  assert.equal((await next.admit()).decision, "allow");
  const uncapped = await turn(project, "uncapped", { variant: "off" }, "unlisted");
  assert.equal((await uncapped.admit()).decision, "allow");
  await prior.report(1);
  const over = await turn(project, "over", tokens(4));
  assert.equal((await over.admit()).decision, "spend_limit");
});

test("legacy gaps block token admission, but a turn with nothing presented creates no gap", async (t) => {
  const project = await openProject(t);
  const empty = await startRun(project, "empty", { item: "one" });
  await abandonTurn(
    project.context,
    { logicalTurn: empty.logicalTurn, fence: empty.fence, event: "nothing_presented" },
    testRunRules,
  );
  const first = await turn(project, "first", tokens(10));
  assert.equal((await first.admit()).decision, "allow");
  await first.report(1);
  await startRun(project, "broken", { item: "one" });
  const next = await turn(project, "next", tokens(10));
  assert.equal((await next.admit()).decision, "spend_unknown");
});

test("giving up an adopted turn with nothing presented leaves the earlier attempt's usage unknown", async (t) => {
  const project = await openProject(t);
  const { context, projectId } = project;
  const run = await startRun(project, "legacy", { item: "one", traversal: "one" });
  const { assignmentId, logicalTurn, fence: priorFence } = run;
  const fence = await run.replace();
  await run.resume(fence);
  const adoption = { variant: "adopt_native_resume", turn: logicalTurn, priorFence } as const;
  await reserveTurn(context, { projectId, assignmentId, fence, requestId: "adopt", adoption }, testRunRules);
  await abandonTurn(context, { logicalTurn, fence, event: "nothing_presented" }, testRunRules);
  const next = await turn(project, "next", tokens(10));
  assert.equal((await next.admit()).decision, "spend_unknown");
});
