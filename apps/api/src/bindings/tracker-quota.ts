import type { AgentQuota } from "@acharapakha/factory-connectors/linear-agent";
import { digest } from "@acharapakha/factory-contracts/digest";
import { MAX_REPORTED_QUOTA_WAIT_MS } from "@acharapakha/factory-contracts/temporal";
import {
  type ProjectContext,
  type QuotaAccount,
  readQuotaAccount,
  recordQuotaActivity,
} from "@acharapakha/factory-platform-db";

const trackerAccount = { provider: "claude", providerAccountRef: "host-login" };
const instant = (ms: number) => new Date(ms).toISOString();

function milliseconds(instant: string) {
  const ms = Date.parse(instant);
  if (!Number.isFinite(ms)) throw new Error("Invalid quota time");
  return ms;
}

/** Used for tracker reads and for the lead's account under the start lock. */
export function trackerDeadlines(stored: QuotaAccount | undefined) {
  let limit = stored?.limit?.retryAt ? milliseconds(stored.limit.retryAt) : 0;
  for (const { observedAt, window } of stored?.readings ?? []) {
    if (!window.limitReached && window.remaining !== 0) continue;
    const start = milliseconds(observedAt);
    const reset = window.resetsAt ? milliseconds(window.resetsAt) : 0;
    // Date an unknown reset from the observation, never from the next look.
    const usable = window.kind !== "usage" && reset > start && reset - start <= MAX_REPORTED_QUOTA_WAIT_MS;
    limit = Math.max(limit, usable ? reset : start + 30_000);
  }
  return { limit, outage: stored?.outage?.retryAt ? milliseconds(stored.outage.retryAt) : 0 };
}

/** Tracker calls use the same login as turns, but have no turn fence and claim no slot. */
export function trackerQuota(open: () => Promise<ProjectContext>): AgentQuota {
  return {
    async read() {
      const stored = await readQuotaAccount(await open(), trackerAccount);
      return trackerDeadlines(stored);
    },
    async reject(at, until) {
      const observedAt = instant(at);
      const retryAt = instant(until);
      const input = { ...trackerAccount, observedAt, retryAt };
      const request = { workflowId: `tracker-limit/${digest(input)}`, effectSeq: 0, operation: "tracker.limit", input };
      await recordQuotaActivity(await open(), request, async ({ area }) => ({
        result: await area.retry(trackerAccount, "limit", ({ limit }) => {
          // A turn can report a longer wait while the tracker program is running.
          const existing = limit?.retryAt ? milliseconds(limit.retryAt) : 0;
          if (limit && at < existing) {
            if (limit.earlyTrial || until <= existing) return;
            return {
              observedAt: instant(Math.max(at, milliseconds(limit.observedAt))),
              retryAt,
              consecutiveFailures: limit.consecutiveFailures,
            };
          }
          return { observedAt, retryAt, consecutiveFailures: (limit?.consecutiveFailures ?? 0) + 1 };
        }),
      }));
    },
  };
}
