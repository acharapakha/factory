// What is left of the plan, asked from a stand-in. The real program is never started here.

import { afterEach, describe, expect, it, setSystemTime } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ClaudeHost, claudeRuntime } from "@acharapakha/factory-connectors/runtime-claude";
import { checkRules, validateQuotaObservation } from "@acharapakha/factory-contracts";

const testCleanups: (() => unknown)[] = [];
function registerTestCleanup(cleanup: () => unknown): void {
  testCleanups.push(cleanup);
}

async function read(printed: string) {
  const root = mkdtempSync(join(tmpdir(), "claude-quota-"));
  registerTestCleanup(() => rmSync(root, { recursive: true, force: true }));
  const program = join(root, "claude");
  writeFileSync(program, "stand-in", { mode: 0o700 });
  const calls: { args: string[]; input: string }[] = [];
  const host: ClaudeHost = {
    launch: async () => expect.unreachable("no session starts"),
    runBounded: async () => expect.unreachable("no bounded command"),
    runBriefly: async ({ args, input }) => {
      if (args[0] === "--version") return "2.1.358 (Claude Code)\n";
      calls.push({ args: [...args], input });
      return printed;
    },
  };
  const runtime = claudeRuntime(
    {
      program,
      profile: { model: "claude-opus-5-6", effort: "medium" },
      tools: ["mcp__factory__ping"],
      runToken: () => expect.unreachable("no session starts"),
    },
    host,
  );
  const reading = await runtime.pollQuota("host-login");
  expect(validateQuotaObservation(reading)).toBeTruthy();
  expect(checkRules(reading)).toStrictEqual([]);
  expect(calls[0]?.args).toContain("--disable-slash-commands");
  expect(calls[0]?.args).toContain("--input-format");
  expect(JSON.parse(calls[0]?.input ?? "{}")).toStrictEqual({
    type: "control_request",
    request_id: "usage",
    request: { subtype: "get_usage", skip_behaviors: true },
  });
  return reading;
}

const usageResponse = (response: object, subtype = "success", request_id = "usage") =>
  JSON.stringify({
    type: "control_response",
    response: { subtype, request_id, response },
  });

const limitsAnswer = (
  rate_limits: object | null,
  rate_limits_available = true,
  subscription_type: string | null = "enterprise",
) =>
  usageResponse({
    subscription_type,
    rate_limits_available,
    rate_limits,
    behaviors: null,
  });

describe("quota", () => {
  // Why: a used-up window of one model would block every other model of the account, and disabled extra usage on a
  // windowed plan must not mask its active windows.
  it("the windows of all models are read while per-model windows and disabled overage on windowed plans are ignored", async () => {
    setSystemTime(new Date("2026-12-30T10:00:00.000Z"));
    const reading = await read(
      limitsAnswer({
        five_hour: { utilization: 100, resets_at: "2026-12-30T14:00:00.000Z" },
        seven_day: { utilization: 64, resets_at: "2027-01-05T14:00:00.000Z" },
        seven_day_opus: { utilization: 100, resets_at: "2027-01-05T14:00:00.000Z" },
        model_scoped: [{ name: "Fable", utilization: 100, resets_at: "2027-01-05T14:00:00.000Z" }],
        limits: null,
        extra_usage: { is_enabled: false, monthly_limit: null, used_credits: null, utilization: null },
      }),
    );
    expect(reading).toMatchObject({
      provider: "claude",
      providerAccountRef: "host-login",
      variant: "observed",
      windows: [
        { kind: "five_hour", unit: "percent", remaining: 0, limitReached: true, resetsAt: "2026-12-30T14:00:00.000Z" },
        {
          kind: "seven_day",
          unit: "percent",
          remaining: 36,
          limitReached: false,
          resetsAt: "2027-01-05T14:00:00.000Z",
        },
      ],
    });
    expect(reading.variant === "observed" && reading.windows.length).toBe(2);
  });

  // Why: without the reset the factory can't tell a rest that must last for days from one that is soon full again.
  it("normalizes UTC and offset resets and omits past, malformed or out-of-range resets", async () => {
    setSystemTime(new Date("2026-12-31T05:00:00.000Z"));
    const resets = async (sessionReset: unknown, weekReset: unknown) => {
      const reading = await read(
        limitsAnswer({
          five_hour: { utilization: 40, resets_at: sessionReset },
          seven_day: { utilization: 18, resets_at: weekReset },
          limits: null,
          extra_usage: null,
        }),
      );
      if (reading.variant !== "observed") expect.unreachable();
      expect(reading.windows.map(({ remaining }) => remaining)).toStrictEqual([60, 82]);
      return reading.windows.map(({ resetsAt }) => resetsAt);
    };
    expect(await resets("2026-12-31T09:30:00+01:00", "2027-01-05T15:00:00+01:00")).toStrictEqual([
      "2026-12-31T08:30:00.000Z",
      "2027-01-05T14:00:00.000Z",
    ]);
    expect(await resets("2026-12-31T00:00:00-08:00", "2027-01-05T12:59:00.000Z")).toStrictEqual([
      "2026-12-31T08:00:00.000Z",
      "2027-01-05T12:59:00.000Z",
    ]);
    // A five-hour window accepts at most six hours (5h + 1h rounding); a 20-hour reset is rejected.
    expect(await resets("2026-12-31T11:00:00.000Z", "2027-01-07T06:00:00.000Z")).toStrictEqual([
      "2026-12-31T11:00:00.000Z",
      "2027-01-07T06:00:00.000Z",
    ]);
    expect(await resets("2027-01-01T01:00:00.000Z", "2027-01-07T06:00:01.000Z")).toStrictEqual([undefined, undefined]);
    expect(await resets("2026-12-31T04:00:00.000Z", "2027-01-20T15:00:00.000Z")).toStrictEqual([undefined, undefined]);
    expect(await resets("not-a-timestamp", "2027-02-30T15:00:00Z")).toStrictEqual([undefined, undefined]);
  });

  it("calculates remaining allowance for usage-billed plans with a spending limit, without a limit, and at the limit", async () => {
    setSystemTime(new Date("2027-01-02T10:00:00.000Z"));
    // When extra_usage (45.72% left) is slightly tighter than the rounded monthly summary (46% left), the tighter 45.72% wins without borrowing another cap's reset.
    const withLimit = await read(
      limitsAnswer({
        five_hour: null,
        seven_day: null,
        limits: [
          {
            kind: "spend",
            group: "monthly",
            percent: 54,
            resets_at: "2027-02-01T00:00:00.000Z",
            severity: "normal",
            is_active: true,
          },
        ],
        extra_usage: {
          is_enabled: true,
          monthly_limit: 50000,
          used_credits: 27140,
          utilization: 54.28,
          currency: "USD",
        },
      }),
    );
    expect(withLimit).toMatchObject({
      variant: "observed",
      windows: [
        {
          kind: "usage",
          unit: "percent",
          remaining: 45.72,
          limitReached: false,
        },
      ],
    });
    if (withLimit.variant !== "observed") expect.unreachable();
    expect(withLimit.windows[0]?.resetsAt).toBe(undefined);

    // A separate monthly group cap with slightly less left (19.5% vs 20%, or 0.5% vs 1%) always wins over a looser personal cap.
    for (const [usedCredits, groupPercent, expectedRemaining] of [
      [40000, 80.5, 19.5],
      [49500, 99.5, 0.5],
    ] as const) {
      const tighterGroup = await read(
        limitsAnswer({
          five_hour: null,
          seven_day: null,
          limits: [
            {
              kind: "spend",
              group: "monthly",
              percent: groupPercent,
              resets_at: "2027-02-01T00:00:00.000Z",
              severity: "warning",
              is_active: true,
            },
          ],
          extra_usage: {
            is_enabled: true,
            monthly_limit: 50000,
            used_credits: usedCredits,
            utilization: (usedCredits / 50000) * 100,
            currency: "USD",
          },
        }),
      );
      expect(tighterGroup).toMatchObject({
        variant: "observed",
        windows: [
          {
            kind: "usage",
            unit: "percent",
            remaining: expectedRemaining,
            limitReached: false,
            resetsAt: "2027-02-01T00:00:00.000Z",
          },
        ],
      });
    }

    const withoutLimit = await read(
      limitsAnswer({
        five_hour: null,
        seven_day: null,
        limits: null,
        extra_usage: {
          is_enabled: true,
          monthly_limit: null,
          used_credits: 27140,
          utilization: null,
          currency: "USD",
        },
      }),
    );
    expect(withoutLimit).toMatchObject({
      variant: "observed",
      windows: [{ kind: "usage", unit: "unknown", limitReached: false }],
    });

    const groupSpendLimit = await read(
      limitsAnswer({
        five_hour: null,
        seven_day: null,
        limits: [
          {
            kind: "spend",
            group: "monthly",
            percent: 75,
            resets_at: "2027-01-08T00:00:00.000Z",
            severity: "warning",
            is_active: true,
          },
        ],
        extra_usage: {
          is_enabled: true,
          monthly_limit: null,
          used_credits: 75000,
          utilization: null,
          currency: "USD",
        },
      }),
    );
    expect(groupSpendLimit).toMatchObject({
      variant: "observed",
      windows: [
        {
          kind: "usage",
          unit: "percent",
          remaining: 25,
          limitReached: false,
          resetsAt: "2027-01-08T00:00:00.000Z",
        },
      ],
    });

    // An exhausted spending-group limit blocks the account even when personal extra_usage still has room.
    const exhaustedGroupWithPersonalRoom = await read(
      limitsAnswer({
        five_hour: null,
        seven_day: null,
        limits: [
          {
            kind: "spend",
            group: "team",
            percent: 100,
            resets_at: "2027-01-27T00:00:00.000Z",
            severity: "reached",
            is_active: true,
          },
        ],
        extra_usage: {
          is_enabled: true,
          monthly_limit: 50000,
          used_credits: 25000,
          utilization: 50,
          currency: "USD",
        },
      }),
    );
    expect(exhaustedGroupWithPersonalRoom).toMatchObject({
      variant: "observed",
      windows: [
        {
          kind: "usage",
          unit: "percent",
          remaining: 0,
          limitReached: true,
          resetsAt: "2027-01-27T00:00:00.000Z",
        },
      ],
    });

    // When personal extra_usage is tighter than an unrelated group limit, it does not borrow the group's reset.
    const tighterPersonalWithoutReset = await read(
      limitsAnswer({
        five_hour: null,
        seven_day: null,
        limits: [
          {
            kind: "spend",
            group: "team",
            percent: 10,
            resets_at: "2027-01-08T00:00:00.000Z",
            severity: "normal",
            is_active: true,
          },
        ],
        extra_usage: {
          is_enabled: true,
          monthly_limit: 50000,
          used_credits: 40000,
          utilization: 80,
          currency: "USD",
        },
      }),
    );
    expect(tighterPersonalWithoutReset).toMatchObject({
      variant: "observed",
      windows: [{ kind: "usage", unit: "percent", remaining: 20, limitReached: false }],
    });
    if (tighterPersonalWithoutReset.variant !== "observed") expect.unreachable();
    expect(tighterPersonalWithoutReset.windows[0]?.resetsAt).toBe(undefined);

    for (const extra_usage of [
      { is_enabled: true, monthly_limit: 50000, used_credits: 50000, utilization: 100, currency: "USD" },
      { is_enabled: true, monthly_limit: 50000, used_credits: 51200, utilization: 102.4, currency: "USD" },
      { is_enabled: true, monthly_limit: 0, used_credits: 0, utilization: 100, currency: "USD" },
      { is_enabled: false, monthly_limit: null, used_credits: null, utilization: null, currency: "USD" },
    ]) {
      const exhausted = await read(
        limitsAnswer({
          five_hour: null,
          seven_day: null,
          limits: [
            {
              kind: "spend",
              group: "monthly",
              percent: 100,
              resets_at: "2027-01-09T00:00:00.000Z",
              severity: "reached",
              is_active: true,
            },
          ],
          extra_usage,
        }),
      );
      expect(exhausted).toMatchObject({
        variant: "observed",
        windows: [
          {
            kind: "usage",
            unit: "percent",
            remaining: 0,
            limitReached: true,
            resetsAt: "2027-01-09T00:00:00.000Z",
          },
        ],
      });
    }
  });

  for (const [name, printed] of [
    ["no answer", ""],
    ["signed out or API key", limitsAnswer(null, false)],
    ["failed provider query", limitsAnswer(null, true)],
    ["an error response", usageResponse({}, "error")],
    [
      "an impossible window share",
      limitsAnswer({
        five_hour: null,
        seven_day: { utilization: 640, resets_at: null },
        limits: null,
        extra_usage: null,
      }),
    ],
    [
      "a spending limit without usage figures",
      limitsAnswer({
        five_hour: null,
        seven_day: null,
        limits: null,
        extra_usage: { is_enabled: true, monthly_limit: 50000, used_credits: null, utilization: null },
      }),
    ],
    [
      "negative usage numbers",
      limitsAnswer({
        five_hour: null,
        seven_day: null,
        limits: null,
        extra_usage: { is_enabled: true, monthly_limit: -1, used_credits: 0, utilization: null },
      }),
    ],
    [
      "a Max account with no initialized windows and extra usage disabled",
      limitsAnswer(
        {
          five_hour: null,
          seven_day: null,
          limits: null,
          extra_usage: { is_enabled: false, monthly_limit: null, used_credits: null, utilization: null },
        },
        true,
        "max",
      ),
    ],
    [
      "a Pro account with unread windows and optional extra usage enabled",
      limitsAnswer(
        {
          five_hour: null,
          seven_day: null,
          limits: null,
          extra_usage: { is_enabled: true, monthly_limit: 5000, used_credits: 1000, utilization: 20 },
        },
        true,
        "pro",
      ),
    ],
    [
      "unread windows with disabled extra usage and no active spend limit",
      limitsAnswer({
        five_hour: null,
        seven_day: null,
        limits: null,
        extra_usage: { is_enabled: false, monthly_limit: null, used_credits: null, utilization: null },
      }),
    ],
  ] as const)
    it(`${name} gives no reading and stops nothing`, async () => {
      expect((await read(printed)).variant).toBe("unavailable");
    });
});

afterEach(async () => {
  setSystemTime();
  const errors: unknown[] = [];
  for (const cleanup of testCleanups.splice(0).reverse()) {
    try {
      await cleanup();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length) throw new AggregateError(errors, "Test cleanup failed");
});
