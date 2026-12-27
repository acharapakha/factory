import type { AgentQuota } from "@acharapakha/factory-connectors/linear-agent";
import type { QuotaQuery, QuotaWindow } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { MAX_REPORTED_QUOTA_WAIT_MS } from "@acharapakha/factory-contracts/temporal";
import type { ProjectContext, readProjectSetup, recordActivity } from "@acharapakha/factory-platform-db";

interface Retry {
  observedAt: string;
  retryAt: string | null;
  consecutiveFailures: number;
}
interface Account {
  readings: readonly { observedAt: string; window: QuotaWindow }[];
  limit: Retry | null;
  outage: Retry | null;
}

interface QuotaArea {
  retry(query: QuotaQuery, cause: "limit", decide: (current: Account) => Retry | undefined): Promise<number>;
}

/** Builds without account storage still serialize calls and keep a local deadline. */
export interface TrackerStorage {
  readProjectSetup: typeof readProjectSetup;
  readQuotaAccount?(context: ProjectContext, query: QuotaQuery): Promise<Account | undefined>;
  recordQuotaActivity?(
    context: ProjectContext,
    request: Parameters<typeof recordActivity>[1],
    write: (ops: { area: QuotaArea }) => Promise<{ result: number }>,
  ): Promise<unknown>;
}

const account = { provider: "claude", providerAccountRef: "host-login" };
const instant = (ms: number) => new Date(ms).toISOString();

/** Tracker calls use the same login as turns, but have no turn fence and claim no slot. */
export function trackerQuota(
  { readQuotaAccount, recordQuotaActivity }: TrackerStorage,
  open: () => Promise<ProjectContext>,
): AgentQuota | undefined {
  if (!readQuotaAccount && !recordQuotaActivity) return;
  if (!readQuotaAccount || !recordQuotaActivity) throw new Error("Incomplete quota storage");
  return {
    async read() {
      const stored = await readQuotaAccount(await open(), account);
      let limit = stored?.limit?.retryAt ? Date.parse(stored.limit.retryAt) : 0;
      for (const { observedAt, window } of stored?.readings ?? []) {
        if (!window.limitReached && window.remaining !== 0) continue;
        const start = Date.parse(observedAt);
        const reset = window.resetsAt ? Date.parse(window.resetsAt) : 0;
        // Date an unknown reset from the observation, never from the next look.
        const usable = reset > start && reset - start <= MAX_REPORTED_QUOTA_WAIT_MS;
        limit = Math.max(limit, usable ? reset : start + 30_000);
      }
      return { limit, outage: stored?.outage?.retryAt ? Date.parse(stored.outage.retryAt) : 0 };
    },
    async reject(at, until) {
      const observedAt = instant(at);
      const retryAt = instant(until);
      const input = { ...account, observedAt, retryAt };
      const request = { workflowId: `tracker-limit/${digest(input)}`, effectSeq: 0, operation: "tracker.limit", input };
      await recordQuotaActivity(await open(), request, async ({ area }) => ({
        result: await area.retry(account, "limit", ({ limit }) => {
          // A turn can report a longer wait while the tracker program is running.
          if (limit?.retryAt && observedAt < limit.retryAt) {
            if (retryAt <= limit.retryAt) return;
            return {
              observedAt: instant(Math.max(at, Date.parse(limit.observedAt))),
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
