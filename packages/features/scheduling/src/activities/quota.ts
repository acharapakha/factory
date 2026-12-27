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
  let trial = !readings.length && !!(limit || outage);
  for (const { observedAt, window } of readings) {
    if ([limit?.observedAt, outage?.observedAt].some((at) => at && at >= observedAt)) trial = true;
    if (!window.limitReached && window.remaining !== 0) continue;
    trial = true;
    let reset = window.resetsAt;
    if (!reset || reset <= observedAt) {
      const start = parseWireInstant(observedAt);
      if (start === null) throw new Error("Invalid quota observation time");
      reset = new Date(
        start + profileRetryDelayMs({ variant: "binding_exhausted" }, { now: () => start }, 0),
      ).toISOString();
    }
    if (reset > (retryAt ?? now)) {
      retryAt = reset;
      reason = "quota_exhausted";
    }
  }
  return { block: retryAt ? { retryAt, reason } : undefined, trial };
}
