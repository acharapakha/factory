import {
  type Instant,
  implementActivity,
  type ObservationDisposition,
  type QuotaObservation,
  type QuotaQuery,
  type QuotaState,
  type QuotaTurn,
  registerActivities,
  validateInstant,
  validateObservationDisposition,
} from "@acharapakha/factory-contracts";
import { digest, type JsonValue } from "@acharapakha/factory-contracts/digest";
import { MAX_REPORTED_QUOTA_WAIT_MS } from "@acharapakha/factory-contracts/temporal";
import {
  type ProjectContext,
  type QuotaAccount,
  type QuotaRetry,
  recordQuotaActivity,
  StorageError,
} from "@acharapakha/factory-platform-db";
import { ApplicationFailure } from "@temporalio/activity";

const FRESH_MS = 120_000;
const FIRST_RETRY_MS = 30_000;
const EARLY_RESET_MS = 120_000;

function usableReset(observedAt: Instant, resetsAt?: Instant): Instant | undefined {
  if (resetsAt && resetsAt > observedAt && Date.parse(resetsAt) - Date.parse(observedAt) <= MAX_REPORTED_QUOTA_WAIT_MS)
    return resetsAt;
}

function invalid(message: string): never {
  throw ApplicationFailure.nonRetryable(message, "invalid_request");
}

async function stored<T>(work: Promise<T>) {
  try {
    return await work;
  } catch (error) {
    if (error instanceof StorageError && error.final) throw ApplicationFailure.nonRetryable(error.message, error.code);
    throw error;
  }
}

// An elapsed reset permits a trial. Only a new reading can report a balance for the new window.
function state(query: QuotaQuery, account: QuotaAccount | undefined, now: Instant): QuotaState {
  const { readings = [], limit, outage, unavailableAt } = account ?? {};
  const windows: QuotaState["windows"] = [];
  let limited = !!limit?.retryAt && limit.retryAt > now;
  let fresh = readings.length > 0;
  let oldest = readings[0];
  for (const reading of readings) {
    const { observedAt, window } = reading;
    if (!oldest || observedAt < oldest.observedAt) oldest = reading;
    const age = Date.parse(now) - Date.parse(observedAt);
    const exhausted = window.limitReached || window.remaining === 0;
    const reset = window.kind === "usage" ? undefined : usableReset(observedAt, window.resetsAt);
    const expired = exhausted && !reset ? age >= FIRST_RETRY_MS : window.resetsAt && window.resetsAt <= now;
    if (expired || age < 0 || age > FRESH_MS || (unavailableAt && unavailableAt >= observedAt)) fresh = false;
    if (expired) continue;
    if (exhausted) limited = true;
    const { resetsAt, ...balance } = window;
    const keepReset = window.kind === "usage" ? !!resetsAt && resetsAt > observedAt : !!reset;
    windows.push(resetsAt && !keepReset ? balance : window);
  }
  // An old positive reading cannot outlive a refusal, even after the delay or a successful trial.
  for (const retry of [limit, outage]) {
    if (!retry || !oldest) continue;
    if (
      retry.earlyTrial ||
      retry.observedAt >= oldest.observedAt ||
      (retry.retryAt && oldest.observedAt < retry.retryAt)
    )
      fresh = false;
  }
  const offline = outage?.retryAt && outage.retryAt > now;
  return {
    ...query,
    schemaVersion: 1,
    revision: account?.revision ?? 0,
    windows,
    observedAt: oldest?.observedAt ?? unavailableAt ?? limit?.observedAt ?? outage?.observedAt ?? now,
    freshness: fresh ? "fresh" : oldest ? "stale" : "unknown",
    measurementQuality: oldest?.measurementQuality ?? "reported",
    availability: limited ? "limited" : offline ? "unavailable" : fresh ? "available" : "unknown",
    reservation: "none",
    evidenceRef: oldest?.evidenceRef ?? "quota-unknown",
  };
}

export function createQuotaStateActivity(
  read: (query: QuotaQuery) => Promise<QuotaAccount | undefined>,
  now: () => Instant = () => new Date().toISOString(),
) {
  return implementActivity("usage.quotaState.v1", async (query) => {
    const account = await stored(read(query));
    const at = now();
    if (!validateInstant(at)) invalid("Clock did not produce a canonical UTC instant");
    return state(query, account, at);
  });
}

function retryAfter(turn: QuotaTurn, account: QuotaAccount, cause: "limit" | "outage"): QuotaRetry | undefined {
  const prior = account[cause];
  const { observedAt, outcome, resetsAt } = turn;
  if (outcome === "success") {
    if (prior?.retryAt) {
      if (observedAt < prior.retryAt) return;
    } else {
      // An exhausted window alone can also have opened a trial, without a refusal.
      if (cause !== "limit") return;
      const trial = account.readings.some(({ window, observedAt: at }) => {
        if (!window.limitReached && window.remaining !== 0) return false;
        const reset = window.kind === "usage" ? undefined : usableReset(at, window.resetsAt);
        const deadline = reset ? Date.parse(reset) : Date.parse(at) + FIRST_RETRY_MS;
        return Date.parse(observedAt) >= deadline && (!prior || Date.parse(prior.observedAt) < deadline);
      });
      if (!trial) return;
    }
    return { observedAt, retryAt: null, consecutiveFailures: 0 };
  }
  // The cap of a plan billed by usage can be raised before its reset, so it is asked about again soon.
  const billedByUsage = account.readings.some(({ window }) => window.kind === "usage");
  const reset = billedByUsage ? undefined : usableReset(observedAt, resetsAt);
  if (prior?.retryAt && observedAt < prior.retryAt) {
    if (prior.earlyTrial || !reset || reset <= prior.retryAt) return;
    // A delayed reset may extend the wait without moving the refusal time backwards.
    const extension = { observedAt, retryAt: reset, consecutiveFailures: prior.consecutiveFailures };
    if (observedAt < prior.observedAt) extension.observedAt = prior.observedAt;
    return extension;
  }
  const consecutiveFailures = (prior?.consecutiveFailures ?? 0) + 1;
  const delay = Math.min(900_000, FIRST_RETRY_MS * 2 ** (consecutiveFailures - 1));
  const retryAt = reset ?? new Date(Date.parse(observedAt) + delay).toISOString();
  return { observedAt, retryAt, consecutiveFailures };
}

// All known windows must come from this same provider reading. A partial poll cannot release a wait.
function earlyReset(account: QuotaAccount, observedAt: Instant, evidenceRef: string): boolean {
  const { limit, unavailableAt, readings } = account;
  return (
    !!limit &&
    Date.parse(observedAt) - Date.parse(limit.observedAt) >= EARLY_RESET_MS &&
    (!unavailableAt || unavailableAt < observedAt) &&
    readings.every(
      (r) =>
        r.observedAt === observedAt &&
        r.evidenceRef === evidenceRef &&
        r.measurementQuality !== "estimated" &&
        !r.window.limitReached &&
        (r.window.kind === "usage"
          ? r.window.remaining === undefined || r.window.remaining > 0
          : (r.window.remaining ?? 0) > 0) &&
        (!r.window.resetsAt || r.window.resetsAt > observedAt),
    )
  );
}

async function record(context: ProjectContext, value: QuotaTurn | QuotaObservation): Promise<ObservationDisposition> {
  const input: JsonValue = JSON.parse(JSON.stringify(value));
  const turn = "outcome" in value;
  const request = turn
    ? {
        workflowId: `quota-turn/${value.fence.runId}/${value.fence.generation}`,
        effectSeq: value.logicalTurn.logicalTurnSeq,
        operation: "usage.recordQuotaTurn.v1",
        input,
      }
    : { workflowId: `quota/${digest(input)}`, effectSeq: 0, operation: "usage.observe.v1", input };
  const saved = await stored(
    recordQuotaActivity(context, request, async ({ area }) => {
      if (!turn) return { result: await area.observe(value, earlyReset) };
      const { account, outcome } = value;
      const causes = outcome === "success" ? (["limit", "outage"] as const) : [outcome];
      let before: number | undefined;
      let revision = 0;
      for (const cause of causes) {
        revision = await area.retry(account, cause, (current) => {
          before ??= current.revision;
          return retryAfter(value, current, cause);
        });
      }
      return {
        result:
          revision === before
            ? { variant: "superseded", currentRevision: revision }
            : { variant: "accepted", revision },
      };
    }),
  );
  if (!validateObservationDisposition(saved)) throw new Error("Invalid stored quota disposition");
  return saved;
}

export function quotaWrites(context: ProjectContext) {
  return registerActivities([
    implementActivity("usage.observe.v1", (input) => record(context, input)),
    implementActivity("usage.recordQuotaTurn.v1", async (input) => {
      if (input.logicalTurn.projectId !== context.projectId) invalid("The turn belongs to a different project");
      if (input.resetsAt && input.outcome !== "limit") invalid("Only a limit has a reset");
      return record(context, input);
    }),
  ]);
}
