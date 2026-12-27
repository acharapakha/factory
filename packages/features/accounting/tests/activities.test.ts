import assert from "node:assert/strict";
import { test } from "node:test";
import { ActivityContractError, validateContract } from "@acharapakha/factory-contracts";
import { createQuotaStateActivity, quotaWrites } from "@acharapakha/factory-features/accounting/activities";
import type { QuotaAccount } from "@acharapakha/factory-platform-db";
import { aFence, aLogicalTurn } from "@acharapakha/factory-testkit";
import { ApplicationFailure } from "@temporalio/activity";

const AT = "2026-12-22T12:00:00.000Z";
const query = { provider: "claude", providerAccountRef: "acct-1" };

function invalid(error: unknown): boolean {
  if (error instanceof ActivityContractError) return error.code === "invalid_request" && error.nonRetryable;
  return error instanceof ApplicationFailure && error.type === "invalid_request" && error.nonRetryable === true;
}

// Why: RunWorkflow requires quotaState to echo provider and account while reporting unknown availability with no numbers.
test("usage.quotaState.v1 returns unknown quota state with no window numbers and passes contract validation", async () => {
  const answer = await createQuotaStateActivity(
    async () => undefined,
    () => AT,
  ).run(query);
  assert.deepEqual(answer, {
    schemaVersion: 1,
    ...query,
    revision: 0,
    windows: [],
    observedAt: AT,
    freshness: "unknown",
    measurementQuality: "reported",
    availability: "unknown",
    reservation: "none",
    evidenceRef: "quota-unknown",
  });
  assert.ok(validateContract("urn:factory:usage:QuotaState:1", answer).ok);
});

// A fresh partial poll cannot renew the balance of a window it missed.
test("the oldest window bounds freshness and a missed poll invalidates even a recent balance", async () => {
  const first = {
    observedAt: AT,
    window: { kind: "5h", unit: "percent", remaining: 30, limitReached: false },
    measurementQuality: "measured",
    evidenceRef: "first",
  } as const;
  const account: QuotaAccount = {
    ...query,
    revision: 2,
    readings: [
      {
        ...first,
        observedAt: "2026-12-22T12:01:00.000Z",
        evidenceRef: "second",
        window: { ...first.window, kind: "7d" },
      },
      first,
    ],
    unavailableAt: null,
    limit: null,
    outage: null,
  };
  const at = (time: string) =>
    createQuotaStateActivity(
      async () => account,
      () => time,
    ).run(query);
  const recent = await at("2026-12-22T12:02:00.000Z");
  assert.equal(recent.availability, "available");
  assert.equal(recent.freshness, "fresh");
  assert.equal(recent.observedAt, AT);
  assert.equal(recent.evidenceRef, "first");
  const stale = await at("2026-12-22T12:02:00.001Z");
  assert.equal(stale.availability, "unknown");
  assert.equal(stale.freshness, "stale");
  account.unavailableAt = "2026-12-22T12:01:10.000Z";
  assert.equal((await at("2026-12-22T12:01:11.000Z")).availability, "unknown");
});

// A reset at or before the observation cannot date a new allowance or prove a limit has cleared.
test("an invalid reset never grants a balance and a limit without a usable reset allows only a trial", async () => {
  const at = async (now: string, limitReached: boolean, resetsAt = AT) => {
    const window = {
      kind: "5h",
      unit: "percent" as const,
      remaining: limitReached ? 0 : 80,
      limitReached,
      resetsAt,
    };
    return createQuotaStateActivity(
      async () => ({
        ...query,
        revision: 1,
        limit: null,
        outage: null,
        unavailableAt: null,
        readings: [{ observedAt: AT, window, evidenceRef: "poll", measurementQuality: "reported" }],
      }),
      () => now,
    ).run(query);
  };
  assert.equal((await at(AT, false)).availability, "unknown");
  assert.equal((await at(AT, true)).availability, "limited");
  const retry = "2026-12-22T12:00:30.000Z";
  const trial = await at(retry, true);
  assert.equal(trial.availability, "unknown");
  assert.deepEqual(trial.windows, []);
  assert.equal((await at(retry, true, "2026-12-30T12:00:00.000Z")).availability, "limited");
  const distant = "2026-12-30T12:00:00.001Z";
  assert.equal((await at(AT, true, distant)).windows[0]?.resetsAt, undefined);
  assert.equal((await at(retry, true, distant)).availability, "unknown");
});

// Neither a successful turn nor a provider outage can set a plan deadline.
test("only a limit can name a quota reset", async () => {
  const logicalTurn = aLogicalTurn();
  const resetsAt = "2026-12-22T13:00:00.000Z";
  const record = quotaWrites({ projectId: logicalTurn.projectId })["usage.recordQuotaTurn.v1"];
  for (const outcome of ["outage", "success"] as const) {
    await assert.rejects(
      record({ account: query, logicalTurn, fence: aFence(), observedAt: AT, outcome, resetsAt }),
      invalid,
    );
  }
});

// Why: a non-canonical clock or malformed quota input must fail immediately as non-retryable invalid_request, never hang.
test("accounting activities reject invalid clock instants and malformed wire payloads non-retryably", async () => {
  const badClock = createQuotaStateActivity(
    async () => undefined,
    () => "2026-12-22",
  );
  await assert.rejects(badClock.run(query), invalid);
  const activities = quotaWrites({ projectId: aLogicalTurn().projectId });
  await assert.rejects(
    createQuotaStateActivity(async () => undefined).run({ ...query, provider: "BAD PROVIDER" }),
    invalid,
  );
  await assert.rejects(
    activities["usage.observe.v1"]({
      ...query,
      variant: "observed",
      observedAt: AT,
      origin: "rpc",
      windows: [{ kind: "5h", remaining: 50, unit: "unknown", limitReached: false }],
      measurementQuality: "reported",
      evidenceRef: "ev-1",
    }),
    invalid,
  );
});
