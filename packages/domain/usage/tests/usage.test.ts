import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assessLimit,
  decideTurnSpend,
  findModelPrice,
  formatUsd,
  priceAttempt,
  sumUsage,
  type UsageCounts,
  type UsageTotal,
} from "../src/index.ts";

const opus = "claude-opus-5-6";
const sonnet = "claude-sonnet-5-6";
const haiku = "claude-haiku-5-5";
const fable = "claude-fable-5-2";
const counts = {
  newInputTokens: 10_000,
  cachedInputTokens: 40_000,
  outputTokens: 15_000,
  cacheWriteTokens: 0,
};
const price = (model: string, counts: UsageCounts | null) => priceAttempt({ provider: "claude", model, counts });
const usd = (amount: string, currency = "USD") => ({ variant: "money", limit: { amount, currency } }) as const;
const tokens = (limit: number) => ({ variant: "tokens", limit }) as const;

function assertCost({ pricedUsd }: UsageTotal, billionthsOfUsd: bigint) {
  assert.equal(pricedUsd.coefficient * 1_000_000_000n, billionthsOfUsd * pricedUsd.scale);
}

test("the published Opus example prices all three reported categories", () => {
  const usage = price(opus, counts);
  assertCost(usage, 348_000_000n);
  assert.equal(formatUsd(usage.pricedUsd), "0.35");
  assert.equal(usage.tokens, 65_000n);
});

test("cache writes replace fresh input and use the higher published write rate", () => {
  const split = { newInputTokens: 2_000, cachedInputTokens: 1_000, outputTokens: 1_000, cacheWriteTokens: 1_000 };
  for (const [model, cost] of [
    [opus, 32_200_000n],
    [sonnet, 16_100_000n],
    [fable, 64_200_000n],
  ] as const) {
    const usage = price(model, split);
    assertCost(usage, cost);
    assert.equal(usage.tokens, 4_000n);
    assert.equal(usage.atMost, true);
  }
  assert.equal(findModelPrice({ provider: "claude", model: sonnet })?.rates[1], "2.50");
});

test("Haiku uses the high tier only above 100,000 total prompt tokens", () => {
  const boundary = { newInputTokens: 99_999, cachedInputTokens: 1, outputTokens: 1, cacheWriteTokens: 0 };
  const low = price(haiku, boundary);
  assertCost(low, 10_000_410n);
  assert.equal(low.atMost, false);

  const extraRead = price(haiku, { ...boundary, cachedInputTokens: 2 });
  assertCost(extraRead, 50_002_100n);
  assert.equal(extraRead.atMost, true);

  const extraWrite = price(haiku, { ...boundary, newInputTokens: 100_001, cachedInputTokens: 0, cacheWriteTokens: 1 });
  assertCost(extraWrite, 50_003_500n);
  assert.equal(extraWrite.atMost, true);
});

test("invalid or absent counts leave a gap while a reported zero is counted", () => {
  for (const invalid of [
    null,
    { ...counts, newInputTokens: -1 },
    { ...counts, cachedInputTokens: Number.MAX_SAFE_INTEGER + 1 },
    { ...counts, outputTokens: 0.5 },
    { ...counts, cacheWriteTokens: 10_001 },
  ]) {
    assert.equal(price(opus, invalid).missingCounts, 1);
    assert.equal(price(opus, invalid).unpricedAttempts, 1);
  }
  const zero = price(opus, { newInputTokens: 0, cachedInputTokens: 0, outputTokens: 0, cacheWriteTokens: 0 });
  assert.equal(zero.missingCounts, 0);
  assert.equal(zero.unpricedAttempts, 0);
  assert.equal(zero.atMost, false);
  assertCost(zero, 0n);
});

test("an alias or mismatched provider is unpriced but counts toward token limits", () => {
  for (const [provider, model] of [
    ["claude", "opus"],
    ["codex", opus],
  ] as const) {
    const usage = priceAttempt({ provider, model, counts });
    assert.equal(usage.unpricedAttempts, 1);
    assert.equal(usage.tokens, 65_000n);
    assert.equal(assessLimit(usage, { cap: usd("1"), warnThresholds: [] }).state, "unknown");
    assert.equal(assessLimit(usage, { cap: tokens(65_000), warnThresholds: [] }).state, "reached");
  }
});

test("without a split all new input may be cache writes, and the bound counts toward a money limit", () => {
  const usage = price(opus, { ...counts, cacheWriteTokens: null });
  assertCost(usage, 388_000_000n);
  assert.equal(usage.atMost, true);
  assert.equal(assessLimit(usage, { cap: usd("0.388"), warnThresholds: [] }).state, "reached");
  assert.equal(assessLimit(usage, { cap: usd("0.39"), warnThresholds: [] }).state, "below");
  assert.equal(price(opus, { ...counts, newInputTokens: 0, cacheWriteTokens: null }).atMost, false);
});

test("group sums round once and preserve gaps and upper bounds", () => {
  const splittable = { newInputTokens: 1_250, cachedInputTokens: 0, outputTokens: 0, cacheWriteTokens: 0 };
  const part = price(sonnet, splittable);
  assert.equal(formatUsd(part.pricedUsd), "0.00");
  const exact = sumUsage([part, part]);
  assert.equal(formatUsd(exact.pricedUsd), "0.01");
  const upper = price(sonnet, { ...splittable, cacheWriteTokens: 1_250 });
  const subtotal = sumUsage([exact, upper]);
  assert.equal(assessLimit(subtotal, { cap: usd("0.01"), warnThresholds: [] }).state, "reached");
  const combined = sumUsage([subtotal, price(opus, null), price("opus", counts)]);
  assertCost(combined, 10_000_000n);
  assert.equal(combined.tokens, 68_750n);
  assert.equal(combined.atMost, true);
  assert.equal(combined.missingCounts, 1);
  assert.equal(combined.unpricedAttempts, 2);
  assert.equal(assessLimit(combined, { cap: tokens(68_751), warnThresholds: [] }).state, "unknown");
  assert.equal(assessLimit(combined, { cap: usd("0.02"), warnThresholds: [] }).state, "unknown");
});

test("money limits and warning fractions compare their decimal spellings before display rounding", () => {
  const usage = price(sonnet, { newInputTokens: 3_500, cachedInputTokens: 0, outputTokens: 0, cacheWriteTokens: 0 });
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
  assert.deepEqual(assessLimit(price(opus, counts), { cap, softTokenBudget: 65_000, warnThresholds: [1] }), {
    state: "warning",
    crossed: [1],
  });
});

test("invalid effective caps have no comparison", () => {
  for (const cap of [usd("10", "EUR"), usd("0.00"), usd("-1"), usd("1e-2"), tokens(Number.MAX_SAFE_INTEGER + 1)]) {
    assert.deepEqual(assessLimit(price(opus, counts), { cap, warnThresholds: [1] }), {
      state: "unknown",
      crossed: [],
    });
  }
});

// Why: a lost report must not reopen a limit that the known part has already used up.
test("a limit that the known part reaches is reached although a report is missing", () => {
  const output = { newInputTokens: 0, cachedInputTokens: 0, outputTokens: 100_000, cacheWriteTokens: 0 };
  const usage = sumUsage([price(opus, output), price(opus, null)]);
  const state = (cap: ReturnType<typeof usd>) => assessLimit(usage, { cap, warnThresholds: [] }).state;
  assert.equal(state(usd("2")), "reached");
  assert.equal(state(usd("2.01")), "unknown");
});

test("a missing cap leaves turn admission unknown", () => {
  assert.equal(decideTurnSpend({ provider: "claude", model: opus, cap: null }, []), "spend_unknown");
});

test("a reached money cap stops an unlisted model even with a missing report", () => {
  const prior = { provider: "claude", model: opus, counts };
  const proposal = { provider: "claude", model: "unlisted", cap: usd("0.348") };
  assert.equal(decideTurnSpend(proposal, [prior, { ...prior, counts: null }]), "spend_limit");
});

test("a disabled cap allows a turn despite a missing report", () => {
  const model = { provider: "claude", model: opus };
  assert.equal(decideTurnSpend({ ...model, cap: { variant: "off" } }, [{ ...model, counts: null }]), "allow");
});
