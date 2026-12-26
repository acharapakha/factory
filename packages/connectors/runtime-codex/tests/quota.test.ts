// The reading of what is left of the plan, from the stand-in's answer in the form of the real one.

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { validateQuotaObservation } from "@acharapakha/factory-contracts";
import { alive, type Installed, install } from "./fake.ts";

let fake: Installed;
before(() => {
  fake = install();
});
after(() => fake.dispose());

const inHours = (hours: number) => Math.floor(Date.now() / 1000) + hours * 3600;
const week = (usedPercent: unknown, resetsAt: unknown = inHours(100)) => ({
  usedPercent,
  resetsAt,
  windowDurationMins: 10_080,
});
const limits = (primary: unknown, secondary: unknown = null, more: object = {}) => ({
  ordinaryUsageAllowed: true,
  rateLimits: { primary, secondary, rateLimitReachedType: null, planType: "someone", ...more },
});

async function windows(answer: object | undefined) {
  delete fake.control.limits;
  fake.set({ leaks: [], ...(answer && { limits: answer }) });
  const seen = await fake.runtime.pollQuota("account-1");
  assert.deepEqual(validateQuotaObservation(seen), true);
  // Nothing of the account beside its limits may be stored.
  assert.equal(JSON.stringify(seen).includes("someone"), false);
  return seen.variant === "observed" ? seen.windows : seen.variant;
}

// Why: the host chooses a provider and a time by these numbers. Percent used, not left, and seconds, not
// milliseconds, are what the program gives.
test("each window has what is left, its length and its reset", async () => {
  const at = inHours(3);
  assert.deepEqual(await windows(limits({ usedPercent: 25, resetsAt: at, windowDurationMins: 300 }, week(100, null))), [
    {
      kind: "5h",
      unit: "percent",
      remaining: 75,
      limitReached: false,
      resetsAt: new Date(at * 1000).toISOString(),
    },
    { kind: "7d", unit: "percent", remaining: 0, limitReached: true },
  ]);
});

test("an account that is stopped for another reason has reached a limit", async () => {
  const seen = await windows({ ...limits(week(10)), ordinaryUsageAllowed: false });
  assert.ok(Array.isArray(seen) && seen.some((window) => window.limitReached));
});

// Why: a wrong number would send work to an empty plan. Unknown must look unknown.
describe("what can't be read is unavailable", () => {
  for (const [name, answer] of [
    ["a refusal", undefined],
    ["no window", limits(null)],
    ["no limits", {}],
    ["a percentage as text", limits(week("10"))],
    ["a negative percentage", limits(week(-1))],
    ["a reset in milliseconds", limits(week(10, Date.now()))],
    ["one bad window beside a good one", limits(week(10), week(null))],
  ] as const)
    test(name, async () => {
      assert.equal(await windows(answer), "unavailable");
    });

  test("a server that never answers, which is then ended", async () => {
    fake.set({ leaks: ["silentAccount"], limits: limits(week(10)) });
    const seen = await fake.open({ askTimeoutMs: 1_500 }).pollQuota("account-1");
    assert.equal(seen.variant, "unavailable");
    assert.deepEqual(
      fake.allLaunches().filter((launch) => alive(launch.pid)),
      [],
    );
  });
});
