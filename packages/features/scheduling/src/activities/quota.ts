import { MAX_REPORTED_QUOTA_WAIT_MS } from "@acharapakha/factory-contracts/temporal";
import { parseWireInstant, profileRetryDelayMs } from "@acharapakha/factory-domain/runs";
import type { QuotaAccount } from "@acharapakha/factory-platform-db";

const WEEK_MS = 604_800_000;
/** A run asks for a reading older than two minutes just before the choice, so one this old was not given again. */
const KNOWN_MS = 300_000;

/**
 * The windows that say what is left. One that was reset since its reading says nothing. An old share, or one from before
 * the provider gave no answer, is not known any more: others may have used the account since.
 */
const current = (account: QuotaAccount | undefined, now: string) =>
  (account?.readings ?? []).flatMap(({ observedAt, window: { kind, unit, remaining, resetsAt } }) => {
    if (unit !== "percent" || remaining === undefined || (resetsAt && resetsAt <= now)) return [];
    const { unavailableAt } = account ?? {};
    const known =
      !(unavailableAt && unavailableAt >= observedAt) && Date.parse(now) - Date.parse(observedAt) <= KNOWN_MS;
    return [{ kind, remaining, resetsAt, observedAt, known }];
  });

/** What is left for the time until the reset, in the window with the least. An unknown reset counts as a week away. */
function paceOf(account: QuotaAccount | undefined, now: string): number | undefined {
  const windows = current(account, now);
  // The one that isn't known could be the one with the least.
  if (windows.some(({ known }) => !known)) return;
  const paces = windows.map(
    ({ remaining, resetsAt }) => remaining / (resetsAt ? Date.parse(resetsAt) - Date.parse(now) : WEEK_MS),
  );
  return paces.length ? Math.min(...paces) : undefined;
}

const minute = (instant: string) => `${instant.slice(0, 16).replace("T", " ")} UTC`;

/** What one provider has left, in words for the status. */
export function leftText(account: QuotaAccount | undefined, now: string): string {
  const { block } = allowance(account, now);
  if (block) return `not usable until ${minute(block.retryAt)}`;
  const { unavailableAt, readings = [] } = account ?? {};
  if (unavailableAt && readings.every((r) => r.observedAt <= unavailableAt))
    return `unknown, no answer at ${minute(unavailableAt)}`;
  const left = current(account, now).map(({ kind, remaining, resetsAt, observedAt, known }) =>
    known
      ? `${Math.floor(remaining)}% of ${kind} left, reset ${resetsAt ? minute(resetsAt) : "unknown"}`
      : `${kind} unknown, last told at ${minute(observedAt)}`,
  );
  if (left.length) return left.join(" and ");
  return `unknown, ${readings.length ? "its last answer gave no current share" : "it has not told yet"}`;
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
  return { block: retryAt ? { retryAt, reason } : undefined, trial, pace: paceOf(account, now) };
}
