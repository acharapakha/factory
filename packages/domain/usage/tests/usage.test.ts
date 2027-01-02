import { describe, expect, it } from "bun:test";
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
  expect(pricedUsd.coefficient * 1_000_000_000n).toBe(billionthsOfUsd * pricedUsd.scale);
}

describe("usage", () => {
  it("an attempt with no cache writes prices all three reported categories", () => {
    const usage = price(standard, counts);
    assertCost(usage, 348_000_000n);
    expect(formatUsd(usage.pricedUsd)).toBe("0.35");
    expect(usage.tokens).toBe(65_000n);
  });

  it("cache writes replace fresh input and use the higher cache write rate", () => {
    const split = { newInputTokens: 2_000, cachedInputTokens: 1_000, outputTokens: 1_000, cacheWriteTokens: 1_000 };
    const usage = price(standard, split);
    assertCost(usage, 32_200_000n);
    expect(usage.tokens).toBe(4_000n);
    expect(usage.atMost).toBe(true);
  });

  it("the higher tier applies only above the total prompt token threshold", () => {
    const boundary = { newInputTokens: 99, cachedInputTokens: 1, outputTokens: 1, cacheWriteTokens: 0 };
    const low = price(tiered, boundary);
    assertCost(low, 103_500n);
    expect(low.atMost).toBe(false);

    const extraRead = price(tiered, { ...boundary, cachedInputTokens: 2 });
    assertCost(extraRead, 507_000n);
    expect(extraRead.atMost).toBe(true);

    const extraWrite = price(tiered, { ...boundary, newInputTokens: 101, cachedInputTokens: 0, cacheWriteTokens: 1 });
    assertCost(extraWrite, 515_000n);
    expect(extraWrite.atMost).toBe(true);
  });

  it("a supplied price admits another provider's model under a money cap", () => {
    const priced = { provider: "example", model: "listed" };
    const unpriced = { ...priced, model: "unlisted" };
    const models = [{ ...priced, rates: ["2", "3", "4", "1", "5"] }] as const;
    const prior = { ...priced, counts };
    assertCost(priceAttempt(prior, models), 135_000_000n);
    expect(decideTurnSpend({ ...priced, cap: usd("1") }, [prior], models)).toBe("allow");
    expect(decideTurnSpend({ ...priced, cap: usd("0.135") }, [prior], models)).toBe("spend_limit");
    expect(decideTurnSpend({ ...unpriced, cap: usd("1") }, [], models)).toBe("spend_unknown");
    expect(decideTurnSpend({ ...unpriced, cap: tokens(1) }, [], models)).toBe("allow");
  });

  it("invalid or absent counts leave a gap while a reported zero is counted", () => {
    for (const invalid of [
      null,
      { ...counts, newInputTokens: -1 },
      { ...counts, cachedInputTokens: Number.MAX_SAFE_INTEGER + 1 },
      { ...counts, outputTokens: 0.5 },
      { ...counts, cacheWriteTokens: 10_001 },
    ]) {
      expect(price(standard, invalid).missingCounts).toBe(1);
      expect(price(standard, invalid).unpricedAttempts).toBe(1);
    }
    const zero = price(standard, { newInputTokens: 0, cachedInputTokens: 0, outputTokens: 0, cacheWriteTokens: 0 });
    expect(zero.missingCounts).toBe(0);
    expect(zero.unpricedAttempts).toBe(0);
    expect(zero.atMost).toBe(false);
    assertCost(zero, 0n);
  });

  it("an alias or mismatched provider is unpriced but counts toward token limits", () => {
    for (const [attemptProvider, model] of [
      [provider, "alias"],
      ["other", standard],
    ] as const) {
      const usage = priceAttempt({ provider: attemptProvider, model, counts }, modelPrices);
      expect(usage.unpricedAttempts).toBe(1);
      expect(usage.tokens).toBe(65_000n);
      expect(assessLimit(usage, { cap: usd("1"), warnThresholds: [] }).state).toBe("unknown");
      expect(assessLimit(usage, { cap: tokens(65_000), warnThresholds: [] }).state).toBe("reached");
    }
  });

  it("without a split all new input may be cache writes, and the bound counts toward a money limit", () => {
    const usage = price(standard, { ...counts, cacheWriteTokens: null });
    assertCost(usage, 388_000_000n);
    expect(usage.atMost).toBe(true);
    expect(assessLimit(usage, { cap: usd("0.388"), warnThresholds: [] }).state).toBe("reached");
    expect(assessLimit(usage, { cap: usd("0.39"), warnThresholds: [] }).state).toBe("below");
    expect(price(standard, { ...counts, newInputTokens: 0, cacheWriteTokens: null }).atMost).toBe(false);
    expect(price(standard, { ...counts, newInputTokens: 0, cacheWriteTokens: null, atMost: true }).atMost).toBe(true);
  });

  it("identical fresh and write rates stay exact unless the counts are marked as an upper bound", () => {
    const flat = [{ provider, model: "flat", rates: ["1.50", "1.50", "1.50", "0.075", "7.50"] }] as const;
    const exact = priceAttempt(
      { provider, model: "flat", counts: { newInputTokens: 1_000, cachedInputTokens: 2_000, outputTokens: 500 } },
      flat,
    );
    assertCost(exact, 5_400_000n);
    expect(exact.atMost).toBe(false);
    const bounded = priceAttempt(
      {
        provider,
        model: "flat",
        counts: { newInputTokens: 1_000, cachedInputTokens: 2_000, outputTokens: 500, atMost: true },
      },
      flat,
    );
    assertCost(bounded, 5_400_000n);
    expect(bounded.atMost).toBe(true);
  });

  it("group sums round once and preserve gaps and upper bounds", () => {
    const splittable = { newInputTokens: 1_250, cachedInputTokens: 0, outputTokens: 0, cacheWriteTokens: 0 };
    const part = price(economy, splittable);
    expect(formatUsd(part.pricedUsd)).toBe("0.00");
    const exact = sumUsage([part, part]);
    expect(formatUsd(exact.pricedUsd)).toBe("0.01");
    const upper = price(economy, { ...splittable, cacheWriteTokens: 1_250 });
    const subtotal = sumUsage([exact, upper]);
    expect(assessLimit(subtotal, { cap: usd("0.01"), warnThresholds: [] }).state).toBe("reached");
    const combined = sumUsage([subtotal, price(standard, null), price("alias", counts)]);
    assertCost(combined, 10_000_000n);
    expect(combined.tokens).toBe(68_750n);
    expect(combined.atMost).toBe(true);
    expect(combined.missingCounts).toBe(1);
    expect(combined.unpricedAttempts).toBe(2);
    expect(assessLimit(combined, { cap: tokens(68_751), warnThresholds: [] }).state).toBe("unknown");
    expect(assessLimit(combined, { cap: usd("0.02"), warnThresholds: [] }).state).toBe("unknown");
  });

  it("money limits and warning fractions compare their decimal spellings before display rounding", () => {
    const usage = price(economy, { newInputTokens: 3_500, cachedInputTokens: 0, outputTokens: 0, cacheWriteTokens: 0 });
    expect(assessLimit(usage, { cap: usd("0.0070000000000000001"), warnThresholds: [1] })).toStrictEqual({
      state: "below",
      crossed: [],
    });
    expect(assessLimit(usage, { cap: usd("0.007"), warnThresholds: [0.5, 1, 1] })).toStrictEqual({
      state: "reached",
      crossed: [0.5, 1],
    });
    expect(assessLimit(usage, { cap: usd("0.07"), warnThresholds: [0.1, 0.11] })).toStrictEqual({
      state: "warning",
      crossed: [0.1],
    });
    expect(assessLimit(usage, { cap: usd("70000"), warnThresholds: [1e-7, 2e-7] })).toStrictEqual({
      state: "warning",
      crossed: [1e-7],
    });
  });

  it("token totals stay exact beyond the safe integer range", () => {
    const usage = price("unlisted", { ...counts, newInputTokens: Number.MAX_SAFE_INTEGER });
    const total = sumUsage([usage, usage]);
    expect(total.tokens).toBe(18_014_398_509_591_982n);
  });

  it("cap-off uses the supplied soft token denominator and ignores zero fractions", () => {
    const cap = { variant: "off" } as const;
    expect(assessLimit(sumUsage([]), { cap, softTokenBudget: 10, warnThresholds: [0, 0.5] })).toStrictEqual({
      state: "below",
      crossed: [],
    });
    expect(assessLimit(price(standard, counts), { cap, softTokenBudget: 65_000, warnThresholds: [1] })).toStrictEqual({
      state: "warning",
      crossed: [1],
    });
  });

  it("invalid effective caps have no comparison", () => {
    for (const cap of [usd("10", "EUR"), usd("0.00"), usd("-1"), usd("1e-2"), tokens(Number.MAX_SAFE_INTEGER + 1)]) {
      expect(assessLimit(price(standard, counts), { cap, warnThresholds: [1] })).toStrictEqual({
        state: "unknown",
        crossed: [],
      });
    }
  });

  // Why: a lost report must not reopen a limit that the known part has already used up.
  it("a limit that the known part reaches is reached although a report is missing", () => {
    const output = { newInputTokens: 0, cachedInputTokens: 0, outputTokens: 100_000, cacheWriteTokens: 0 };
    const usage = sumUsage([price(standard, output), price(standard, null)]);
    const state = (cap: ReturnType<typeof usd>) => assessLimit(usage, { cap, warnThresholds: [] }).state;
    expect(state(usd("2"))).toBe("reached");
    expect(state(usd("2.01"))).toBe("unknown");
  });

  it("a missing cap leaves turn admission unknown", () => {
    expect(decideTurnSpend({ provider, model: standard, cap: null }, [], modelPrices)).toBe("spend_unknown");
  });

  it("a reached money cap stops an unlisted model even with a missing report", () => {
    const prior = { provider, model: standard, counts };
    const proposal = { provider, model: "unlisted", cap: usd("0.348") };
    expect(decideTurnSpend(proposal, [prior, { ...prior, counts: null }], modelPrices)).toBe("spend_limit");
  });

  it("a disabled cap allows a turn despite a missing report", () => {
    const model = { provider, model: standard };
    expect(decideTurnSpend({ ...model, cap: { variant: "off" } }, [{ ...model, counts: null }], modelPrices)).toBe(
      "allow",
    );
  });
});
