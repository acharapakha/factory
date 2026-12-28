import { MAX_REPORTED_QUOTA_WAIT_MS } from "@acharapakha/factory-contracts/temporal";
import { parseWireInstant, profileRetryDelayMs } from "@acharapakha/factory-domain/runs";
import type { QuotaAccount } from "@acharapakha/factory-platform-db";

/**
 * Every block on this account must clear. After a refusal, an outage or a used-up window one run tries first. An old or
 * missing reading alone holds nobody back: some providers report their limits only during a turn.
 */
export function allowance(account: QuotaAccount | undefined, now: string) {
  const { limit, outage, readings = [] } = account ?? {};
  let retryAt = outage?.retryAt && outage.retryAt > now ? outage.retryAt : undefined;
  let reason: "rate_limited" | "provider_down" | "quota_exhausted" = "provider_down";
  if (limit?.retryAt && limit.retryAt > (retryAt ?? now)) {
    retryAt = limit.retryAt;
    reason = "rate_limited";
  }
  let trial = [limit, outage].some((retry) => {
    const deadline = retry?.retryAt;
    return deadline && (retry.earlyTrial || !readings.length || readings.some((r) => r.observedAt < deadline));
  });
  for (const { observedAt, window } of readings) {
    if (!window.limitReached && window.remaining !== 0) continue;
    let reset = window.resetsAt;
    const start = parseWireInstant(observedAt);
    if (start === null) throw new Error("Invalid quota observation time");
    if (!reset || reset <= observedAt || Date.parse(reset) - start > MAX_REPORTED_QUOTA_WAIT_MS) {
      reset = new Date(
        start + profileRetryDelayMs({ variant: "binding_exhausted" }, { now: () => start }, 0),
      ).toISOString();
    }
    if (limit?.retryAt === null && limit.observedAt >= reset) continue;
    trial = true;
    if (reset > (retryAt ?? now)) {
      retryAt = reset;
      reason = "quota_exhausted";
    }
  }
  /** The latest deadline decides the block, so a longer limit can hide an outage there. */
  const down = !!(outage?.retryAt && outage.retryAt > now);
  return { block: retryAt ? { retryAt, reason } : undefined, trial, down };
}

/**
 * The percentage left in the account's tightest window. A window that was reset since then is full again, and so is one
 * that nobody has read yet.
 */
export function remaining(account: QuotaAccount | undefined, now: string) {
  const left = (account?.readings ?? []).flatMap(({ window }) =>
    window.unit === "percent" && window.remaining !== undefined && !(window.resetsAt && window.resetsAt <= now)
      ? [window.remaining]
      : [],
  );
  return Math.min(100, ...left);
}
