import { describe, expect, it } from "bun:test";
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

describe("activities", () => {
  // Why: RunWorkflow requires quotaState to echo provider and account while reporting unknown availability with no numbers.
  it("usage.quotaState.v1 returns unknown quota state with no window numbers and passes contract validation", async () => {
    const answer = await createQuotaStateActivity(
      async () => undefined,
      () => AT,
    ).run(query);
    expect(answer).toStrictEqual({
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
    expect(validateContract("urn:factory:usage:QuotaState:1", answer).ok).toBeTruthy();
  });

  // Why: after each turn Claude's stream can name a window without its share or its reset. Taken as fresh, it hid what /usage tells.
  it("a recent window without its share or its reset is asked for again", async () => {
    const reading = (window: object) => ({
      observedAt: AT,
      window: { kind: "seven_day", limitReached: false, ...window },
      measurementQuality: "reported" as const,
      evidenceRef: "turn",
    });
    const answer = (window: object) =>
      createQuotaStateActivity(
        async () =>
          ({
            ...query,
            revision: 1,
            readings: [reading(window)],
            unavailableAt: null,
            limit: null,
            outage: null,
          }) as QuotaAccount,
        () => AT,
      ).run(query);
    expect((await answer({ unit: "unknown" })).freshness).toBe("stale");
    expect((await answer({ unit: "percent", remaining: 82 })).freshness).toBe("stale");
    const resetsAt = "2026-12-27T12:00:00.000Z";
    expect((await answer({ unit: "percent", remaining: 82, resetsAt })).freshness).toBe("fresh");
    expect((await answer({ unit: "unknown", limitReached: true })).availability).toBe("limited");
  });

  // A fresh partial poll cannot renew the balance of a window it missed.
  it("the oldest window bounds freshness and a missed poll invalidates even a recent balance", async () => {
    const first = {
      observedAt: AT,
      window: {
        kind: "5h",
        unit: "percent",
        remaining: 30,
        limitReached: false,
        resetsAt: "2026-12-22T15:00:00.000Z",
      },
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
    expect(recent.availability).toBe("available");
    expect(recent.freshness).toBe("fresh");
    expect(recent.observedAt).toBe(AT);
    expect(recent.evidenceRef).toBe("first");
    const stale = await at("2026-12-22T12:02:00.001Z");
    expect(stale.availability).toBe("unknown");
    expect(stale.freshness).toBe("stale");
    account.unavailableAt = "2026-12-22T12:01:10.000Z";
    expect((await at("2026-12-22T12:01:11.000Z")).availability).toBe("unknown");
  });

  // A reset at or before the observation cannot date a new allowance or prove a limit has cleared.
  it("an invalid reset never grants a balance and a limit without a usable reset allows only a trial", async () => {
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
    expect((await at(AT, false)).availability).toBe("unknown");
    expect((await at(AT, true)).availability).toBe("limited");
    const retry = "2026-12-22T12:00:30.000Z";
    const trial = await at(retry, true);
    expect(trial.availability).toBe("unknown");
    expect(trial.windows).toStrictEqual([]);
    expect((await at(retry, true, "2026-12-30T12:00:00.000Z")).availability).toBe("limited");
    const distant = "2026-12-30T12:00:00.001Z";
    expect((await at(AT, true, distant)).windows[0]?.resetsAt).toBe(undefined);
    expect((await at(retry, true, distant)).availability).toBe("unknown");
  });

  // Neither a successful turn nor a provider outage can set a plan deadline.
  it("only a limit can name a quota reset", async () => {
    const logicalTurn = aLogicalTurn();
    const resetsAt = "2026-12-22T13:00:00.000Z";
    const record = quotaWrites({ projectId: logicalTurn.projectId })["usage.recordQuotaTurn.v1"];
    for (const outcome of ["outage", "success"] as const) {
      await expect(
        record({ account: query, logicalTurn, fence: aFence(), observedAt: AT, outcome, resetsAt }),
      ).rejects.toMatchObject(invalid);
    }
  });

  // Why: a non-canonical clock or malformed quota input must fail immediately as non-retryable invalid_request, never hang.
  it("accounting activities reject invalid clock instants and malformed wire payloads non-retryably", async () => {
    const badClock = createQuotaStateActivity(
      async () => undefined,
      () => "2026-12-22",
    );
    await expect(badClock.run(query)).rejects.toMatchObject(invalid);
    const activities = quotaWrites({ projectId: aLogicalTurn().projectId });
    await expect(
      createQuotaStateActivity(async () => undefined).run({ ...query, provider: "BAD PROVIDER" }),
    ).rejects.toMatchObject(invalid);
    await expect(
      activities["usage.observe.v1"]({
        ...query,
        variant: "observed",
        observedAt: AT,
        origin: "rpc",
        windows: [{ kind: "5h", remaining: 50, unit: "unknown", limitReached: false }],
        measurementQuality: "reported",
        evidenceRef: "ev-1",
      }),
    ).rejects.toMatchObject(invalid);
  });
});
