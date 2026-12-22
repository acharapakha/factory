import type { Instant } from "@acharapakha/factory-contracts/kernel";

/** One set of budgets for every connector in v1. A connector that needs its own gets declaration fields later. */
export const DEFAULT_BUDGET = {
  /** `within_retry_budget`: a definite failure returns the step to proposed while fewer attempts than this were made. */
  dispatchAttempts: 3,
  /** The first wait after an unmatched probe. */
  reconcileBackoffStartMs: 30_000,
  /** The longest wait between probes. */
  reconcileBackoffMaxMs: 600_000,
  /** `within_reconcile_budget`: reconciling continues while less than this has passed since the last dispatch. */
  reconcileWindowMs: 7_200_000,
} as const;

/** The wait before the next probe after `missedProbes` unmatched ones: 30 s, doubling, at most 10 min. */
export function reconcileBackoffMs(missedProbes: number): number {
  if (!Number.isInteger(missedProbes) || missedProbes < 0)
    throw new RangeError(`missedProbes must be a whole number >= 0, got ${missedProbes}`);
  const { reconcileBackoffStartMs: start, reconcileBackoffMaxMs: max } = DEFAULT_BUDGET;
  // 2^5 * 30 s already exceeds the cap; stopping there keeps the arithmetic exact.
  return Math.min(start * 2 ** Math.min(missedProbes, 5), max);
}

/** `at` plus `ms`. Instants are whole milliseconds, so the sum is one too. */
export function later(at: Instant, ms: number): Instant {
  return (at + ms) as Instant;
}
