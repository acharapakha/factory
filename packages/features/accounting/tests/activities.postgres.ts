import { afterEach, describe, expect, it } from "bun:test";
import type { QuotaObservation, QuotaTurn } from "@acharapakha/factory-contracts";
import { createQuotaStateActivity, quotaWrites } from "@acharapakha/factory-features/accounting/activities";
import { readQuotaAccount } from "@acharapakha/factory-platform-db";
import { closeLiveProjects, openProject } from "@acharapakha/factory-platform-db/live-run";
import { aFence, aLogicalTurn } from "@acharapakha/factory-testkit";

const account = { provider: "claude", providerAccountRef: "subscription" };
const at = (seconds: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, seconds)).toISOString();
const room = { kind: "5h", unit: "percent", remaining: 80, limitReached: false } as const;
const poll = (seconds: number) => ({
  ...account,
  variant: "observed" as const,
  observedAt: at(seconds),
  origin: "rpc" as const,
  evidenceRef: `poll-${seconds}`,
  windows: [room],
  measurementQuality: "reported" as const,
});

async function setup() {
  const { context } = await openProject();
  const writes = quotaWrites(context);
  const stored = () => readQuotaAccount(context, account);
  const turn = (seq: number, seconds: number, outcome: QuotaTurn["outcome"]): QuotaTurn => ({
    account,
    fence: aFence(),
    logicalTurn: aLogicalTurn({ projectId: context.projectId, logicalTurnSeq: seq }),
    observedAt: at(seconds),
    outcome,
  });
  return {
    observe: writes["usage.observe.v1"],
    record: writes["usage.recordQuotaTurn.v1"],
    state: (seconds: number) => createQuotaStateActivity(stored, () => at(seconds)).run(account),
    stored,
    turn,
  };
}

describe("activities", () => {
  afterEach(closeLiveProjects);

  // A delayed poll and an unavailable poll both miss the current limit. Expiry proves no new balance.
  it("the account stays limited until reset and only a new observation can report availability", async () => {
    const { observe, state } = await setup();
    const report: QuotaObservation = {
      ...account,
      variant: "observed",
      origin: "stream",
      measurementQuality: "reported",
      observedAt: at(10),
      evidenceRef: "limit",
      windows: [{ kind: "5h", unit: "unknown", limitReached: true, resetsAt: at(300) }],
    };
    const clear: QuotaObservation = {
      ...report,
      evidenceRef: "clear",
      windows: [{ kind: "5h", unit: "percent", remaining: 80, limitReached: false }],
    };
    await observe(report);
    expect(await observe({ ...clear, observedAt: at(5) })).toStrictEqual({ variant: "superseded", currentRevision: 1 });
    await observe({ ...account, variant: "unavailable", observedAt: at(20) });
    const limited = await state(299);
    if (limited.revision !== 2) expect.unreachable();
    if (limited.availability !== "limited") expect.unreachable();
    expect(limited.windows).toStrictEqual(report.windows);
    if ((await state(300)).availability !== "unknown") expect.unreachable();
    await observe({ ...clear, observedAt: at(301) });
    if ((await state(302)).availability !== "available") expect.unreachable();
  });

  it("a successful trial after an exhausted window leaves a clearance even without a refusal", async () => {
    const { observe, record, stored, turn } = await setup();
    await observe({ ...poll(0), windows: [{ ...room, remaining: 0, limitReached: true }] });
    await record(turn(1, 20, "success"));
    if ((await stored())?.limit !== null) expect.unreachable();
    await record(turn(2, 30, "success"));
    expect((await stored())?.limit).toStrictEqual({ observedAt: at(30), retryAt: null, consecutiveFailures: 0 });
  });

  // The live reply and its journal can report the same refusal. Neither should count it twice or restart an elapsed wait.
  it("one refusal per attempt, doubling after a failed trial and clearing after a committed trial", async () => {
    const { record, state, stored, turn } = await setup();
    const refusal = turn(1, 0, "limit");
    await expect(record({ ...refusal, logicalTurn: aLogicalTurn() })).rejects.toMatchObject({
      type: "invalid_request",
      nonRetryable: true,
    });
    const results = await Promise.all([record(refusal), record(refusal)]);
    expect<unknown>(results).toStrictEqual(Array(2).fill({ variant: "accepted", revision: 1 }));
    await expect(record({ ...refusal, outcome: "outage" })).rejects.toMatchObject({
      type: "IDEMPOTENCY_CONFLICT",
      nonRetryable: true,
    });
    if ((await state(29)).availability !== "limited") expect.unreachable();
    if ((await state(30)).availability !== "unknown") expect.unreachable();
    await record({ ...turn(1, 30, "limit"), fence: aFence({ generation: 2 }) });
    expect((await stored())?.limit?.retryAt).toBe(at(90));
    await record(turn(2, 91, "success"));
    await record(refusal);
    if ((await stored())?.limit?.consecutiveFailures !== 0) expect.unreachable();
    if ((await state(92)).availability !== "unknown") expect.unreachable();
    let next = 93;
    for (const [index, delay] of [30, 60, 120, 240, 480, 900, 900].entries()) {
      await record(turn(3 + index, next, "limit"));
      next += delay;
      expect((await stored())?.limit?.retryAt).toBe(at(next));
    }
  });

  // An outage has its own retry clock. A late successful turn cannot dismiss a longer plan limit.
  it("a successful trial clears only the elapsed cause and never revives a prior balance", async () => {
    const { observe, record, state, stored, turn } = await setup();
    await observe(poll(0));
    await record(turn(1, 1, "outage"));
    if ((await state(30)).availability !== "unavailable") expect.unreachable();
    if ((await state(31)).availability !== "unknown") expect.unreachable();
    await record({ ...turn(2, 32, "limit"), resetsAt: at(100) });
    await record(turn(3, 40, "success"));
    if ((await stored())?.outage?.retryAt !== null) expect.unreachable();
    if ((await state(99)).availability !== "limited") expect.unreachable();
    if ((await state(100)).availability !== "unknown") expect.unreachable();
  });

  // Other profiles sharing the account can have turns in flight when the first refusal arrives.
  it("overlapping refusals can extend a reset but only a failed trial increases backoff", async () => {
    const { record, stored, turn } = await setup();
    await record({ ...turn(1, 10, "limit"), resetsAt: "2099-12-31T23:59:59.000Z" });
    expect((await stored())?.limit?.retryAt).toBe(at(40));
    await record(turn(2, 11, "limit"));
    expect((await stored())?.limit?.retryAt).toBe(at(40));
    await record({ ...turn(3, 12, "limit"), resetsAt: at(300) });
    expect((await stored())?.limit?.retryAt).toBe(at(300));
    await record(turn(4, 300, "limit"));
    expect((await stored())?.limit?.retryAt).toBe(at(360));
  });

  // A slower host can report the longest reset last. A committed trial still supersedes old evidence.
  it("a delayed reset extends an existing wait and cannot replace a newer success", async () => {
    const { record, stored, turn } = await setup();
    await record(turn(1, 11, "limit"));
    await record({ ...turn(2, 10, "limit"), resetsAt: at(300) });
    expect((await stored())?.limit).toStrictEqual({ observedAt: at(11), retryAt: at(300), consecutiveFailures: 1 });
    await record(turn(3, 300, "success"));
    await record({ ...turn(4, 9, "limit"), resetsAt: at(600) });
    if ((await stored())?.limit?.retryAt !== null) expect.unreachable();
  });

  // A lagging provider can still report room during either kind of wait.
  it("a reading during a wait stays stale at the deadline", async () => {
    const { observe, record, state, turn } = await setup();
    await record(turn(1, 0, "outage"));
    await observe(poll(5));
    if ((await state(30)).availability !== "unknown") expect.unreachable();
    await record(turn(2, 31, "limit"));
    await observe(poll(35));
    if ((await state(36)).freshness !== "stale") expect.unreachable();
    if ((await state(61)).availability !== "unknown") expect.unreachable();
    await observe(poll(62));
    if ((await state(62)).availability !== "available") expect.unreachable();
  });

  // A plan may renew early. Only a complete provider reading can open a trial.
  it("an early reset permits a trial until the next refusal starts another wait", async () => {
    const { observe, record, state, stored, turn } = await setup();
    const both = [room, { ...room, kind: "7d" }];
    await record({ ...turn(1, 0, "limit"), resetsAt: at(3600) });
    await observe({ ...poll(119), windows: both });
    await observe(poll(120));
    await observe({ ...poll(121), windows: both, measurementQuality: "estimated" });
    await observe({ ...poll(122), windows: [room, { ...room, kind: "7d", limitReached: true }] });
    expect((await stored())?.limit?.retryAt).toBe(at(3600));
    await observe({ ...poll(123), windows: both });
    // A refusal from before the renewal can arrive after the poll.
    await record({ ...turn(2, 1, "limit"), resetsAt: at(3600) });
    expect((await stored())?.limit?.retryAt).toBe(at(123));
    if ((await state(123)).availability !== "unknown") expect.unreachable();
    await observe({ ...poll(124), windows: both });
    if ((await state(124)).freshness !== "stale") expect.unreachable();
    await record(turn(3, 125, "limit"));
    expect((await stored())?.limit?.retryAt).toBe(at(185));
    if ((await state(125)).availability !== "limited") expect.unreachable();
  });

  it("a usage-billed poll supersedes older overage readings and releases a wait when a spending limit is removed", async () => {
    const { observe, record, stored, turn } = await setup();
    await observe({
      ...poll(10),
      origin: "stream",
      windows: [{ kind: "overage", unit: "percent", remaining: 0, limitReached: true, resetsAt: at(3600) }],
    });
    await record({ ...turn(1, 10, "limit"), resetsAt: at(3600) });
    // An older usage poll cannot erase or dilute the newer stream rejection.
    expect(
      await observe({
        ...poll(5),
        origin: "cli_command",
        windows: [{ kind: "usage", unit: "unknown", limitReached: false }],
      }),
    ).toStrictEqual({ variant: "superseded", currentRevision: 2 });
    expect((await stored())?.readings.map((r) => r.window.kind)).toStrictEqual(["overage"]);
    expect((await stored())?.limit?.retryAt).toBe(at(3600));
    // Removing the spending limit two minutes later supersedes the old overage reading and opens an early trial.
    await observe({
      ...poll(135),
      origin: "cli_command",
      windows: [{ kind: "usage", unit: "unknown", limitReached: false }],
    });
    expect((await stored())?.readings.map((r) => r.window)).toStrictEqual([
      { kind: "usage", unit: "unknown", limitReached: false },
    ]);
    expect((await stored())?.limit?.retryAt).toBe(at(135));
    expect((await stored())?.limit?.earlyTrial).toBe(true);
  });

  // Why: the owner can raise a cap at any time, and a ticket that sleeps until the reset would miss it for days.
  it("a spending cap reached during a turn is tried again soon, not at its reset days away", async () => {
    const { observe, record, state, stored, turn } = await setup();
    const reset = at(5 * 86_400);
    const usage = (seconds: number, remaining: number) =>
      observe({
        ...poll(seconds),
        origin: "cli_command",
        windows: [{ kind: "usage", unit: "percent", remaining, limitReached: remaining === 0, resetsAt: reset }],
      });
    await usage(10, 5);
    await observe({
      ...poll(60),
      origin: "stream",
      windows: [{ kind: "overage", unit: "unknown", limitReached: true, resetsAt: reset }],
    });
    await record({ ...turn(1, 60, "limit"), resetsAt: reset });
    expect((await stored())?.limit?.retryAt).toBe(at(90));
    await usage(61, 0);
    expect((await state(62)).availability).toBe("limited");
    expect((await state(92)).freshness).toBe("stale");
    await usage(92, 60);
    expect((await state(93)).availability).toBe("available");
  });
});
