import type { SettingsValues } from "@acharapakha/factory-contracts";
import { add, atLeast, type Decimal, parseDecimal, whole } from "./decimal.ts";
import { findModelPrice, type ModelPrice } from "./prices.ts";

export interface UsageCounts {
  /** Fresh input and cache writes combined. */
  readonly newInputTokens: number;
  readonly cachedInputTokens: number;
  readonly outputTokens: number;
  readonly cacheWriteTokens?: number | null;
  readonly atMost?: boolean;
}

export interface AttemptUsage {
  readonly provider: string;
  readonly model: string;
  readonly counts: UsageCounts | null;
}

export interface UsageTotal {
  readonly tokens: bigint;
  readonly pricedUsd: Decimal;
  readonly missingCounts: number;
  readonly unpricedAttempts: number;
  readonly atMost: boolean;
}

const emptyUsage = (): UsageTotal => ({
  tokens: 0n,
  pricedUsd: whole(0n),
  missingCounts: 0,
  unpricedAttempts: 0,
  atMost: false,
});

const validCount = (n: number) => Number.isSafeInteger(n) && n >= 0;

export function priceAttempt(attempt: AttemptUsage, models: readonly ModelPrice[]): UsageTotal {
  const { counts } = attempt;
  if (counts === null) return { ...emptyUsage(), missingCounts: 1, unpricedAttempts: 1 };
  const { newInputTokens, cachedInputTokens, outputTokens, cacheWriteTokens } = counts;
  // Without a split, all new input might have been written at the longer lifetime.
  const written = cacheWriteTokens ?? newInputTokens;
  if (![newInputTokens, cachedInputTokens, outputTokens, written].every(validCount) || written > newInputTokens)
    return { ...emptyUsage(), missingCounts: 1, unpricedAttempts: 1 };

  const newInput = BigInt(newInputTokens);
  const cached = BigInt(cachedInputTokens);
  const output = BigInt(outputTokens);
  const writes = BigInt(written);
  const prompt = newInput + cached;
  const unpriced = { ...emptyUsage(), tokens: prompt + output, unpricedAttempts: 1 };
  const price = findModelPrice(attempt, models);
  if (!price) return unpriced;

  const longPrompt = price.longPrompt && prompt > price.longPrompt.aboveInputTokens ? price.longPrompt : undefined;
  const [inputRate, shortWriteRate, writeRate, readRate, outputRate] = (longPrompt ?? price).rates;
  const freshDecimal = parseDecimal(inputRate);
  const shortWriteDecimal = parseDecimal(shortWriteRate);
  const writeDecimal = parseDecimal(writeRate);
  const readDecimal = parseDecimal(readRate);
  const outputDecimal = parseDecimal(outputRate);
  if (!freshDecimal || !shortWriteDecimal || !writeDecimal || !readDecimal || !outputDecimal) return unpriced;
  let cost = whole(0n);
  for (const [tokens, decimal] of [
    [newInput - writes, freshDecimal],
    [writes, writeDecimal],
    [cached, readDecimal],
    [output, outputDecimal],
  ] as const) {
    cost = add(cost, { coefficient: tokens * decimal.coefficient, scale: decimal.scale });
  }
  const sameRate = (a: Decimal, b: Decimal) => a.coefficient * b.scale === b.coefficient * a.scale;
  const higherWriteRate =
    writes > 0n &&
    (!sameRate(writeDecimal, shortWriteDecimal) || (cacheWriteTokens == null && !sameRate(writeDecimal, freshDecimal)));
  return {
    ...unpriced,
    pricedUsd: { ...cost, scale: cost.scale * 1_000_000n },
    unpricedAttempts: 0,
    atMost: Boolean(counts.atMost) || higherWriteRate || longPrompt !== undefined,
  };
}

export function sumUsage(parts: Iterable<UsageTotal>): UsageTotal {
  let total = emptyUsage();
  for (const part of parts) {
    total = {
      tokens: total.tokens + part.tokens,
      pricedUsd: add(total.pricedUsd, part.pricedUsd),
      missingCounts: total.missingCounts + part.missingCounts,
      unpricedAttempts: total.unpricedAttempts + part.unpricedAttempts,
      atMost: total.atMost || part.atMost,
    };
  }
  return total;
}

export interface LimitSettings {
  readonly cap: SettingsValues["spend.hard_cap"];
  readonly warnThresholds: readonly number[];
  readonly softTokenBudget?: number;
}

export interface LimitAssessment {
  readonly state: "below" | "warning" | "reached" | "unknown";
  readonly crossed: readonly number[];
}

/** The resolved fraction is compared using its canonical decimal spelling. */
function crosses(used: Decimal, limit: Decimal, fraction: number): boolean {
  if (!Number.isFinite(fraction) || fraction <= 0) return false;
  const [mantissa = "", exponent = "0"] = String(fraction).split("e");
  const value = parseDecimal(mantissa, Number(exponent));
  return (
    value !== undefined &&
    atLeast(used, { coefficient: limit.coefficient * value.coefficient, scale: limit.scale * value.scale })
  );
}

export function assessLimit(
  usage: UsageTotal,
  { cap, warnThresholds, softTokenBudget }: LimitSettings,
): LimitAssessment {
  const money = cap.variant === "money";
  const tokenLimit = cap.variant === "tokens" ? cap.limit : softTokenBudget;
  const limit = money
    ? cap.limit.currency === "USD"
      ? parseDecimal(cap.limit.amount)
      : undefined
    : tokenLimit !== undefined && validCount(tokenLimit)
      ? whole(BigInt(tokenLimit))
      : undefined;
  if (!limit || limit.coefficient <= 0n) return { state: "unknown", crossed: [] };

  const used = money ? usage.pricedUsd : whole(usage.tokens);
  const crossed = [...new Set(warnThresholds)].filter((fraction) => crosses(used, limit, fraction));
  // What is missing can only add to it.
  if (cap.variant !== "off" && atLeast(used, limit)) return { state: "reached", crossed };
  if (usage.missingCounts > 0 || (money && usage.unpricedAttempts > 0)) return { state: "unknown", crossed };
  return { state: crossed.length > 0 ? "warning" : "below", crossed };
}

export function decideTurnSpend(
  proposal: Pick<AttemptUsage, "provider" | "model"> & { cap: LimitSettings["cap"] | null },
  earlier: readonly AttemptUsage[],
  models: readonly ModelPrice[],
): "allow" | "spend_limit" | "spend_unknown" {
  const { cap } = proposal;
  if (!cap) return "spend_unknown";
  if (cap.variant === "off") return "allow";
  const usage = sumUsage(earlier.map((attempt) => priceAttempt(attempt, models)));
  const { state } = assessLimit(usage, { cap, warnThresholds: [] });
  if (state === "reached") return "spend_limit";
  if (state === "unknown" || (cap.variant === "money" && !findModelPrice(proposal, models))) return "spend_unknown";
  return "allow";
}
