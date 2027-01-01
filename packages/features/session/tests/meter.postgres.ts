import { afterEach, describe, expect, it } from "bun:test";
import { setTimeout as sleep } from "node:timers/promises";
import type { SettingsValues } from "@acharapakha/factory-contracts";
import { decideTurnSpend } from "@acharapakha/factory-domain/usage";
import {
  abandonTurn,
  readTurnAllowance,
  recordSnapshot,
  recordTurnAdmission,
  recordTurnUsage,
  reserveTurn,
} from "@acharapakha/factory-platform-db";
import {
  clean,
  closeLiveProjects,
  type LiveProject,
  now,
  openProject,
  startRun,
} from "@acharapakha/factory-platform-db/live-run";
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
    allowance: (newInputTokens?: number) =>
      readTurnAllowance(
        context,
        request,
        newInputTokens === undefined ? null : { newInputTokens, cachedInputTokens: 2, outputTokens: 1 },
        decide,
      ),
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

describe("meter", () => {
  let cleanups = new AsyncDisposableStack();
  afterEach(async () => {
    const pending = cleanups.move();
    cleanups = new AsyncDisposableStack();
    await pending.disposeAsync();
  });
  afterEach(closeLiveProjects);
  it("concurrent runs share one allowance and replay their decisions after a late report", async () => {
    const project = await openProject();
    const a = await turn(project, "a", tokens(10));
    const b = await turn(project, "b", tokens(10));
    // Hold the foreign key check at insert until all three callers are waiting, directly or indirectly.
    const owner = await operatorClient();
    cleanups.defer(() => owner.end());
    await owner.query("begin");
    await owner.query(`set local app.project_id='${project.projectId}'`);
    await owner.query("select from public.settings_snapshots for update");
    const release = async () => {
      const waiting = `with recursive behind(pid) as (select pg_backend_pid() union
      select l.pid from pg_locks l join behind b on b.pid=any(pg_blocking_pids(l.pid)) where not l.granted)
      select count(*)::int-1 as n from behind`;
      for (const deadline = Date.now() + 30_000; (await owner.query(waiting)).rows[0]?.n !== 3; ) {
        if (!(Date.now() < deadline)) expect.unreachable("the admissions did not overlap");
        await sleep(5);
      }
      await owner.query("rollback");
    };
    const [first, second, duplicate] = await Promise.all([a.admit(), b.admit(), a.admit(), release()]);
    expect(first).toStrictEqual(duplicate);
    expect([first.decision, second.decision].sort()).toStrictEqual(["allow", "spend_unknown"]);
    const admitted = first.decision === "allow" ? a : b;
    await admitted.report(6);
    expect(await a.admit()).toStrictEqual(first);
    expect(await b.admit()).toStrictEqual(second);
    const next = await turn(project, "next", tokens(10));
    if ((await next.admit()).decision !== "allow") expect.unreachable();
    await next.report(1);
    const review = await turn(project, "review", tokens(13));
    if ((await review.admit()).decision !== "spend_limit") expect.unreachable();
    const restart = await turn(project, "restart", tokens(1), model, "two");
    if ((await restart.admit()).decision !== "allow") expect.unreachable();
  });

  // Why: a review can be repeated inside its turn, and storage gets the usage of that turn only at its end.
  it("a live turn may go on only while its own usage and that of the item stay under the limit", async () => {
    const project = await openProject();
    const prior = await turn(project, "prior", tokens(20));
    if ((await prior.admit()).decision !== "allow") expect.unreachable();
    await prior.report(7); // Ten tokens with the cached input and the output.
    const review = await turn(project, "review", tokens(20));
    if ((await review.admit()).decision !== "allow") expect.unreachable();
    expect(await review.allowance(6)).toBe("allow");
    expect(await review.allowance(7)).toBe("spend_limit");
    expect(await review.allowance()).toBe("spend_unknown");
    // The question stores nothing, so the turn can still report its whole usage.
    await review.report(1);
    const sibling = await turn(project, "sibling", tokens(30));
    if ((await sibling.admit()).decision !== "allow") expect.unreachable();
    expect(await review.allowance(1)).toBe("spend_unknown");
    await review.replace();
    await expect(review.allowance(1)).rejects.toMatchObject({ code: "attempt_superseded" });
    const free = await turn(project, "free", { variant: "off" }, model, "two");
    expect(await free.allowance()).toBe("allow");
  });

  // A provider switch starts another run on the same assignment. It cannot reset the item's spending.
  for (const reported of [true, false])
    it(`a replacement provider inherits ${reported ? "spent tokens" : "a missing report"} after failover`, async () => {
      const project = await openProject();
      const cap = tokens(10);
      const prior = await turn(project, "first", cap);
      if ((await prior.admit()).decision !== "allow") expect.unreachable();
      if (reported) await prior.report(7); // Seven new inputs, two cached inputs and one output.
      const { logicalTurn, fence } = prior.request;
      const handoff = { logicalTurn, fence, event: "failover_fresh_session" } as const;
      await expect(abandonTurn(project.context, { ...handoff, notLaunched: true }, testRunRules)).rejects.toMatchObject(
        {
          code: "invalid_request",
        },
      );
      await abandonTurn(project.context, handoff, testRunRules);
      const next = await turn(project, "second", cap, "gpt-5", "one", {
        provider: "codex",
        assignment: logicalTurn.assignmentId,
      });
      expect((await next.admit()).decision).toBe(reported ? "spend_limit" : "spend_unknown");
    });

  // Why: its program can end without a sum, and then the connector reports nothing. No run may go on uncounted.
  it("an Antigravity turn counts by its report, and without one the ticket stops", async () => {
    const project = await openProject();
    const agy = async (name: string, cap: Cap, item: string) =>
      turn(project, name, cap, "gemini-4-hydrogen-low", item, { provider: "agy" });
    const reported = await agy("reported", tokens(10), "one");
    if ((await reported.admit()).decision !== "allow") expect.unreachable();
    await reported.report(6); // Nine tokens with the cached input and the output.
    const under = await agy("under", tokens(10), "one");
    if ((await under.admit()).decision !== "allow") expect.unreachable();
    await under.report(1);
    if ((await (await agy("over", tokens(10), "one")).admit()).decision !== "spend_limit") expect.unreachable();
    const silent = await agy("silent", tokens(10), "two");
    if ((await silent.admit()).decision !== "allow") expect.unreachable();
    if ((await (await agy("after", tokens(10), "two")).admit()).decision !== "spend_unknown") expect.unreachable();
    // A rate limit before the first answer reports zeros. That is a report and no gap.
    const limited = await agy("limited", tokens(10), "four");
    if ((await limited.admit()).decision !== "allow") expect.unreachable();
    const { fence, logicalTurn } = limited.request;
    await recordTurnUsage(project.context, {
      runId: fence.runId,
      generation: fence.generation,
      turn: logicalTurn.logicalTurnSeq,
      newInputTokens: 0,
      cachedInputTokens: 0,
      outputTokens: 0,
    });
    if ((await (await agy("again", tokens(10), "four")).admit()).decision !== "allow") expect.unreachable();
    // The price list has no model of this provider.
    if ((await (await agy("priced", money("1"), "three")).admit()).decision !== "spend_unknown") expect.unreachable();
  });

  it("only the live reservation and the original settings snapshot can repeat an admission", async () => {
    const project = await openProject();
    const a = await turn(project, "writer", tokens(10));
    const { logicalTurn, fence, snapshotRef } = a.request;
    const changed = await a.snapshot(tokens(1), 2);
    if (!changed.digest) expect.unreachable();
    await expect(
      recordTurnAdmission(
        project.context,
        { ...a.request, snapshotRef: { ...snapshotRef, digest: changed.digest } },
        decide,
      ),
    ).rejects.toMatchObject({ code: "invalid_request" });
    expect(await a.admit()).toStrictEqual({ logicalTurn, fence, decision: "allow" });
    await expect(
      recordTurnAdmission(project.context, { ...a.request, snapshotRef: changed }, decide),
    ).rejects.toMatchObject({
      code: "IDEMPOTENCY_CONFLICT",
    });
    await a.replace();
    await expect(a.admit()).rejects.toMatchObject({ code: "attempt_superseded" });
    const b = await turn(project, "abandoned", { variant: "off" });
    await abandonTurn(
      project.context,
      { logicalTurn: b.request.logicalTurn, fence: b.request.fence, event: "stop_or_cancel" },
      testRunRules,
    );
    await expect(b.admit()).rejects.toMatchObject({ code: "attempt_superseded" });
  });

  it("an ended run cannot repeat an admission even while its fence and reservation are live", async () => {
    const project = await openProject();
    const run = await turn(project, "ended", tokens(10));
    if ((await run.admit()).decision !== "allow") expect.unreachable();
    await project.asOwner(
      `update public.run_fences set run_state=jsonb_set(run_state,'{tag}','"completed"') where run_id=$1`,
      [run.request.fence.runId],
    );
    await expect(run.admit()).rejects.toMatchObject({ code: "attempt_superseded" });
  });

  it("money uses exact stored counts, bounding unsplit input and charging cache writes once", async () => {
    const project = await openProject();
    const prior = await turn(project, "prior", { variant: "off" });
    await prior.report(2);
    // Two unsplit inputs at the write rate, two reads and one output.
    const atBound = await turn(project, "bound", money("0.0000182"));
    if ((await atBound.admit()).decision !== "spend_limit") expect.unreachable();
    const below = await turn(project, "below", money("0.0000183"));
    if ((await below.admit()).decision !== "allow") expect.unreachable();
    await below.report(2, 1);
    const equal = await turn(project, "equal", money("0.0000344"));
    if ((await equal.admit()).decision !== "spend_limit") expect.unreachable();
    const more = await turn(project, "more", money("0.0000345"));
    if ((await more.admit()).decision !== "allow") expect.unreachable();
  });

  it("unpriced models block money only, and invalid effective limits refuse work", async () => {
    const project = await openProject();
    const check = async (name: string, cap: Cap, proposed = model) => {
      const run = await turn(project, name, cap, proposed);
      return (await run.admit()).decision;
    };
    expect(await check("unknown", money("1"), "unlisted")).toBe("spend_unknown");
    expect(await check("currency", money("1", "EUR"))).toBe("spend_unknown");
    expect(await check("zero", money("0"))).toBe("spend_unknown");
    const prior = await turn(project, "prior", tokens(5), "unlisted");
    if ((await prior.admit()).decision !== "allow") expect.unreachable();
    await prior.report(1);
    expect(await check("priced", money("1"))).toBe("spend_unknown");
    expect(await check("token", tokens(4))).toBe("spend_limit");
    expect(await check("under", tokens(5))).toBe("allow");
  });

  it("a missing report blocks a money cap until non-launch is proven, and a real report still counts", async () => {
    const project = await openProject();
    const prior = await turn(project, "prior", money("1"));
    if ((await prior.admit()).decision !== "allow") expect.unreachable();
    await prior.replace();
    const waiting = await turn(project, "waiting", money("1"));
    if ((await waiting.admit()).decision !== "spend_unknown") expect.unreachable();
    const { logicalTurn, fence } = prior.request;
    await abandonTurn(
      project.context,
      { logicalTurn, fence, event: "nothing_presented", notLaunched: true },
      testRunRules,
    );
    const next = await turn(project, "next", money("1"));
    if ((await next.admit()).decision !== "allow") expect.unreachable();
    const uncapped = await turn(project, "uncapped", { variant: "off" }, "unlisted");
    if ((await uncapped.admit()).decision !== "allow") expect.unreachable();
    await prior.report(1);
    const over = await turn(project, "over", tokens(4));
    if ((await over.admit()).decision !== "spend_limit") expect.unreachable();
  });

  it("legacy gaps block token admission, but a turn with nothing presented creates no gap", async () => {
    const project = await openProject();
    const empty = await startRun(project, "empty", { item: "one" });
    await abandonTurn(
      project.context,
      { logicalTurn: empty.logicalTurn, fence: empty.fence, event: "nothing_presented" },
      testRunRules,
    );
    const first = await turn(project, "first", tokens(10));
    if ((await first.admit()).decision !== "allow") expect.unreachable();
    await first.report(1);
    await startRun(project, "broken", { item: "one" });
    const next = await turn(project, "next", tokens(10));
    if ((await next.admit()).decision !== "spend_unknown") expect.unreachable();
  });

  it("giving up an adopted turn with nothing presented leaves the earlier attempt's usage unknown", async () => {
    const project = await openProject();
    const { context, projectId } = project;
    const run = await startRun(project, "legacy", { item: "one", traversal: "one" });
    const { assignmentId, logicalTurn, fence: priorFence } = run;
    const fence = await run.replace();
    await run.resume(fence);
    const adoption = { variant: "adopt_native_resume", turn: logicalTurn, priorFence } as const;
    await reserveTurn(context, { projectId, assignmentId, fence, requestId: "adopt", adoption }, testRunRules);
    await abandonTurn(context, { logicalTurn, fence, event: "nothing_presented" }, testRunRules);
    const next = await turn(project, "next", tokens(10));
    if ((await next.admit()).decision !== "spend_unknown") expect.unreachable();
  });
});
