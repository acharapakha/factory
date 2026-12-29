import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assessLimit,
  decideTurnSpend,
  formatUsd,
  type ModelPrice,
  priceAttempt,
  sumUsage,
  type UsageCounts,
  type UsageTotal,
} from "../src/index.ts";

const provider = "example";
const standard = "standard";
const economy = "economy";
const tiered = "tiered";
const modelPrices = [
  { provider, model: standard, rates: ["4", "6", "8", "0.20", "20"] },
  { provider, model: economy, rates: ["2", "3", "4", "0.10", "10"] },
  {
    provider,
    model: tiered,
    rates: ["1", "2", "3", "0.50", "4"],
    longPrompt: { aboveInputTokens: 100n, rates: ["5", "6", "7", "2", "8"] },
  },
] satisfies readonly ModelPrice[];
const counts = {
  newInputTokens: 10_000,
  cachedInputTokens: 40_000,
  outputTokens: 15_000,
  cacheWriteTokens: 0,
};
const price = (model: string, counts: UsageCounts | null) => priceAttempt({ provider, model, counts }, modelPrices);
const usd = (amount: string, currency = "USD") => ({ variant: "money", limit: { amount, currency } }) as const;
const tokens = (limit: number) => ({ variant: "tokens", limit }) as const;

function assertCost({ pricedUsd }: UsageTotal, billionthsOfUsd: bigint) {
  assert.equal(pricedUsd.coefficient * 1_000_000_000n, billionthsOfUsd * pricedUsd.scale);
}

test("an attempt with no cache writes prices all three reported categories", () => {
  const usage = price(standard, counts);
  assertCost(usage, 348_000_000n);
  assert.equal(formatUsd(usage.pricedUsd), "0.35");
  assert.equal(usage.tokens, 65_000n);
});

test("cache writes replace fresh input and use the higher cache write rate", () => {
  const split = { newInputTokens: 2_000, cachedInputTokens: 1_000, outputTokens: 1_000, cacheWriteTokens: 1_000 };
  const usage = price(standard, split);
  assertCost(usage, 32_200_000n);
  assert.equal(usage.tokens, 4_000n);
  assert.equal(usage.atMost, true);
});

test("the higher tier applies only above the total prompt token threshold", () => {
  const boundary = { newInputTokens: 99, cachedInputTokens: 1, outputTokens: 1, cacheWriteTokens: 0 };
  const low = price(tiered, boundary);
  assertCost(low, 103_500n);
  assert.equal(low.atMost, false);

  const extraRead = price(tiered, { ...boundary, cachedInputTokens: 2 });
  assertCost(extraRead, 507_000n);
  assert.equal(extraRead.atMost, true);

  const extraWrite = price(tiered, { ...boundary, newInputTokens: 101, cachedInputTokens: 0, cacheWriteTokens: 1 });
  assertCost(extraWrite, 515_000n);
  assert.equal(extraWrite.atMost, true);
});

test("a supplied price admits another provider's model under a money cap", () => {
  const priced = { provider: "example", model: "listed" };
  const unpriced = { ...priced, model: "unlisted" };
  const models = [{ ...priced, rates: ["2", "3", "4", "1", "5"] }] as const;
  const prior = { ...priced, counts };
  assertCost(priceAttempt(prior, models), 135_000_000n);
  assert.equal(decideTurnSpend({ ...priced, cap: usd("1") }, [prior], models), "allow");
  assert.equal(decideTurnSpend({ ...priced, cap: usd("0.135") }, [prior], models), "spend_limit");
  assert.equal(decideTurnSpend({ ...unpriced, cap: usd("1") }, [], models), "spend_unknown");
  assert.equal(decideTurnSpend({ ...unpriced, cap: tokens(1) }, [], models), "allow");
});

test("invalid or absent counts leave a gap while a reported zero is counted", () => {
  for (const invalid of [
    null,
    { ...counts, newInputTokens: -1 },
    { ...counts, cachedInputTokens: Number.MAX_SAFE_INTEGER + 1 },
    { ...counts, outputTokens: 0.5 },
    { ...counts, cacheWriteTokens: 10_001 },
  ]) {
    assert.equal(price(standard, invalid).missingCounts, 1);
    assert.equal(price(standard, invalid).unpricedAttempts, 1);
  }
  const zero = price(standard, { newInputTokens: 0, cachedInputTokens: 0, outputTokens: 0, cacheWriteTokens: 0 });
  assert.equal(zero.missingCounts, 0);
  assert.equal(zero.unpricedAttempts, 0);
  assert.equal(zero.atMost, false);
  assertCost(zero, 0n);
});

test("an alias or mismatched provider is unpriced but counts toward token limits", () => {
  for (const [attemptProvider, model] of [
    [provider, "alias"],
    ["other", standard],
  ] as const) {
    const usage = priceAttempt({ provider: attemptProvider, model, counts }, modelPrices);
    assert.equal(usage.unpricedAttempts, 1);
    assert.equal(usage.tokens, 65_000n);
    assert.equal(assessLimit(usage, { cap: usd("1"), warnThresholds: [] }).state, "unknown");
    assert.equal(assessLimit(usage, { cap: tokens(65_000), warnThresholds: [] }).state, "reached");
  }
});

test("without a split all new input may be cache writes, and the bound counts toward a money limit", () => {
  const usage = price(standard, { ...counts, cacheWriteTokens: null });
  assertCost(usage, 388_000_000n);
  assert.equal(usage.atMost, true);
  assert.equal(assessLimit(usage, { cap: usd("0.388"), warnThresholds: [] }).state, "reached");
  assert.equal(assessLimit(usage, { cap: usd("0.39"), warnThresholds: [] }).state, "below");
  assert.equal(price(standard, { ...counts, newInputTokens: 0, cacheWriteTokens: null }).atMost, false);
});

test("group sums round once and preserve gaps and upper bounds", () => {
  const splittable = { newInputTokens: 1_250, cachedInputTokens: 0, outputTokens: 0, cacheWriteTokens: 0 };
  const part = price(economy, splittable);
  assert.equal(formatUsd(part.pricedUsd), "0.00");
  const exact = sumUsage([part, part]);
  assert.equal(formatUsd(exact.pricedUsd), "0.01");
  const upper = price(economy, { ...splittable, cacheWriteTokens: 1_250 });
  const subtotal = sumUsage([exact, upper]);
  assert.equal(assessLimit(subtotal, { cap: usd("0.01"), warnThresholds: [] }).state, "reached");
  const combined = sumUsage([subtotal, price(standard, null), price("alias", counts)]);
  assertCost(combined, 10_000_000n);
  assert.equal(combined.tokens, 68_750n);
  assert.equal(combined.atMost, true);
  assert.equal(combined.missingCounts, 1);
  assert.equal(combined.unpricedAttempts, 2);
  assert.equal(assessLimit(combined, { cap: tokens(68_751), warnThresholds: [] }).state, "unknown");
  assert.equal(assessLimit(combined, { cap: usd("0.02"), warnThresholds: [] }).state, "unknown");
});

test("money limits and warning fractions compare their decimal spellings before display rounding", () => {
  const usage = price(economy, { newInputTokens: 3_500, cachedInputTokens: 0, outputTokens: 0, cacheWriteTokens: 0 });
  assert.deepEqual(assessLimit(usage, { cap: usd("0.0070000000000000001"), warnThresholds: [1] }), {
    state: "below",
    crossed: [],
  });
  assert.deepEqual(assessLimit(usage, { cap: usd("0.007"), warnThresholds: [0.5, 1, 1] }), {
    state: "reached",
    crossed: [0.5, 1],
  });
  assert.deepEqual(assessLimit(usage, { cap: usd("0.07"), warnThresholds: [0.1, 0.11] }), {
    state: "warning",
    crossed: [0.1],
  });
  assert.deepEqual(assessLimit(usage, { cap: usd("70000"), warnThresholds: [1e-7, 2e-7] }), {
    state: "warning",
    crossed: [1e-7],
  });
});

test("token totals stay exact beyond the safe integer range", () => {
  const usage = price("unlisted", { ...counts, newInputTokens: Number.MAX_SAFE_INTEGER });
  const total = sumUsage([usage, usage]);
  assert.equal(total.tokens, 18_014_398_509_591_982n);
});

test("cap-off uses the supplied soft token denominator and ignores zero fractions", () => {
  const cap = { variant: "off" } as const;
  assert.deepEqual(assessLimit(sumUsage([]), { cap, softTokenBudget: 10, warnThresholds: [0, 0.5] }), {
    state: "below",
    crossed: [],
  });
  assert.deepEqual(assessLimit(price(standard, counts), { cap, softTokenBudget: 65_000, warnThresholds: [1] }), {
    state: "warning",
    crossed: [1],
  });
});

test("invalid effective caps have no comparison", () => {
  for (const cap of [usd("10", "EUR"), usd("0.00"), usd("-1"), usd("1e-2"), tokens(Number.MAX_SAFE_INTEGER + 1)]) {
    assert.deepEqual(assessLimit(price(standard, counts), { cap, warnThresholds: [1] }), {
      state: "unknown",
      crossed: [],
    });
  }
});

// Why: a lost report must not reopen a limit that the known part has already used up.
test("a limit that the known part reaches is reached although a report is missing", () => {
  const output = { newInputTokens: 0, cachedInputTokens: 0, outputTokens: 100_000, cacheWriteTokens: 0 };
  const usage = sumUsage([price(standard, output), price(standard, null)]);
  const state = (cap: ReturnType<typeof usd>) => assessLimit(usage, { cap, warnThresholds: [] }).state;
  assert.equal(state(usd("2")), "reached");
  assert.equal(state(usd("2.01")), "unknown");
});

test("a missing cap leaves turn admission unknown", () => {
  assert.equal(decideTurnSpend({ provider, model: standard, cap: null }, [], modelPrices), "spend_unknown");
});

test("a reached money cap stops an unlisted model even with a missing report", () => {
  const prior = { provider, model: standard, counts };
  const proposal = { provider, model: "unlisted", cap: usd("0.348") };
  assert.equal(decideTurnSpend(proposal, [prior, { ...prior, counts: null }], modelPrices), "spend_limit");
});

test("a disabled cap allows a turn despite a missing report", () => {
  const model = { provider, model: standard };
  assert.equal(
    decideTurnSpend({ ...model, cap: { variant: "off" } }, [{ ...model, counts: null }], modelPrices),
    "allow",
  );
});
