import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import type { QuotaObservation, QuotaTurn } from "@acharapakha/factory-contracts";
import { createQuotaStateActivity, quotaWrites } from "@acharapakha/factory-features/accounting/activities";
import { readQuotaAccount } from "@acharapakha/factory-platform-db";
import { openProject } from "@acharapakha/factory-platform-db/live-run";
import { aFence, aLogicalTurn } from "@acharapakha/factory-testkit";

const account = { provider: "claude", providerAccountRef: "subscription" };
const at = (seconds: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, seconds)).toISOString();

async function setup(t: TestContext) {
  const { context } = await openProject(t);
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

// A delayed poll and an unavailable poll both miss the current limit. Expiry proves no new balance.
test("the account stays limited until reset and only a new observation can report availability", async (t) => {
  const { observe, state } = await setup(t);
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
  assert.deepEqual(await observe({ ...clear, observedAt: at(5) }), { variant: "superseded", currentRevision: 1 });
  await observe({ ...account, variant: "unavailable", observedAt: at(20) });
  const limited = await state(299);
  assert.equal(limited.revision, 2);
  assert.equal(limited.availability, "limited");
  assert.deepEqual(limited.windows, report.windows);
  assert.equal((await state(300)).availability, "unknown");
  await observe({ ...clear, observedAt: at(301) });
  assert.equal((await state(302)).availability, "available");
});

// The live reply and its journal can report the same refusal. Neither should count it twice or restart an elapsed wait.
test("one refusal per attempt, doubling after a failed trial and clearing after a committed trial", async (t) => {
  const { record, state, stored, turn } = await setup(t);
  const refusal = turn(1, 0, "limit");
  await assert.rejects(record({ ...refusal, logicalTurn: aLogicalTurn() }), {
    type: "invalid_request",
    nonRetryable: true,
  });
  const results = await Promise.all([record(refusal), record(refusal)]);
  assert.deepEqual(results, Array(2).fill({ variant: "accepted", revision: 1 }));
  await assert.rejects(record({ ...refusal, outcome: "outage" }), { type: "IDEMPOTENCY_CONFLICT", nonRetryable: true });
  assert.equal((await state(29)).availability, "limited");
  assert.equal((await state(30)).availability, "unknown");
  await record({ ...turn(1, 30, "limit"), fence: aFence({ generation: 2 }) });
  assert.equal((await stored())?.limit?.retryAt, at(90));
  await record(turn(2, 91, "success"));
  await record(refusal);
  assert.equal((await stored())?.limit?.consecutiveFailures, 0);
  assert.equal((await state(92)).availability, "unknown");
  let next = 93;
  for (const [index, delay] of [30, 60, 120, 240, 480, 900, 900].entries()) {
    await record(turn(3 + index, next, "limit"));
    next += delay;
    assert.equal((await stored())?.limit?.retryAt, at(next));
  }
});

// An outage has its own retry clock. A late successful turn cannot dismiss a longer plan limit.
test("a successful trial clears only the elapsed cause and never revives a prior balance", async (t) => {
  const { observe, record, state, stored, turn } = await setup(t);
  await observe({
    ...account,
    variant: "observed",
    observedAt: at(0),
    origin: "rpc",
    evidenceRef: "poll",
    windows: [{ kind: "5h", unit: "percent", remaining: 80, limitReached: false }],
    measurementQuality: "reported",
  });
  await record(turn(1, 1, "outage"));
  assert.equal((await state(30)).availability, "unavailable");
  assert.equal((await state(31)).availability, "unknown");
  await record({ ...turn(2, 32, "limit"), resetsAt: at(100) });
  await record(turn(3, 40, "success"));
  assert.equal((await stored())?.outage?.retryAt, null);
  assert.equal((await state(99)).availability, "limited");
  assert.equal((await state(100)).availability, "unknown");
});
