import { MAX_REPORTED_QUOTA_WAIT_MS } from "@acharapakha/factory-contracts/temporal";
import { parseWireInstant, profileRetryDelayMs } from "@acharapakha/factory-domain/runs";
import type { QuotaAccount } from "@acharapakha/factory-platform-db";

const WEEK_MS = 604_800_000;
/** Half of an even share: 50 percent with a whole week to go. */
const SAVED_BELOW = 50 / WEEK_MS;

const percent = (readings: NonNullable<QuotaAccount["readings"]>, now: string) =>
  readings.flatMap(({ window: { kind, unit, remaining, resetsAt } }) =>
    unit === "percent" && remaining !== undefined && !(resetsAt && resetsAt <= now)
      ? [{ kind, remaining, resetsAt }]
      : [],
  );

/**
 * A writer's rank: what is left for the time until the reset, in the window with the least. An unknown reset counts as a
 * week away. Below zero is saved: little left until a reset that is known to be late. Such a one comes after a provider
 * that hasn't told what it has left, which ranks at zero.
 */
function rankOf(left: ReturnType<typeof percent>, now: string): number | undefined {
  const ranks = left.map(({ remaining, resetsAt }) => {
    const pace = remaining / (resetsAt ? Date.parse(resetsAt) - Date.parse(now) : WEEK_MS);
    return resetsAt && pace < SAVED_BELOW ? pace - 1 : pace;
  });
  return ranks.length ? Math.min(...ranks) : undefined;
}

const minute = (instant: string) => `${instant.slice(0, 16).replace("T", " ")} UTC`;

/** What one provider has left, in words for the status. */
export function leftText(account: QuotaAccount | undefined, now: string): string {
  const { block } = allowance(account, now);
  if (block) return `not usable until ${minute(block.retryAt)}`;
  const left = percent(account?.readings ?? [], now).map(
    ({ kind, remaining, resetsAt }) =>
      `${Math.floor(remaining)}% of ${kind} left, reset ${resetsAt ? minute(resetsAt) : "unknown"}`,
  );
  return left.join(" and ") || "unknown";
}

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
  // The tightest window decides. One that was reset since its reading says nothing.
  const left = percent(readings, now);
  return {
    block: retryAt ? { retryAt, reason } : undefined,
    trial,
    ...(left.length && { remaining: Math.min(...left.map((w) => w.remaining)) }),
    rank: rankOf(left, now),
  };
}
