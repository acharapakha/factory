import * as C from "@acharapakha/factory-contracts";
import type { ProjectContext } from "../bindings.ts";
import * as sql from "../statements/quota.ts";
import { clock } from "../statements/step-up.ts";
import type { Tx } from "../transaction.ts";
import { recordActivityWith, repository } from "./activity.ts";
import { invalid, stale } from "./refusal.ts";

export async function readQuotaAccount(ctx: ProjectContext, query: C.QuotaQuery) {
  if (!C.validateQuotaQuery(query)) invalid("Invalid quota query");
  const { provider, providerAccountRef } = query;
  return repository(ctx).run(async (tx) => (await tx.query(sql.read, provider, providerAccountRef))[0]);
}

export async function lockQuotaAccount(tx: Tx, project: string, query: C.QuotaQuery) {
  if (!C.validateQuotaQuery(query)) invalid("Invalid quota query");
  const { provider, providerAccountRef } = query;
  const [existing] = await tx.query(sql.lock, provider, providerAccountRef);
  if (existing) return existing;
  await tx.query(sql.ensure, project, provider, providerAccountRef);
  const [account] = await tx.query(sql.lock, provider, providerAccountRef);
  if (!account) throw new Error("Missing quota account");
  return account;
}

async function save(tx: Tx, account: sql.QuotaAccount) {
  const [revision] = await tx.query(
    sql.save,
    account.provider,
    account.providerAccountRef,
    account.revision,
    JSON.stringify(account.readings),
    account.unavailableAt,
    account.limit && JSON.stringify(account.limit),
    account.outage && JSON.stringify(account.outage),
  );
  if (revision === undefined) stale();
  return revision;
}

// A fast host clock could otherwise prevent newer readings and successful trials from taking effect.
async function checkTime(tx: Tx, observedAt: C.Instant) {
  const [now] = await tx.query(clock);
  if (now === undefined) throw new Error("Missing database time");
  if (Date.parse(observedAt) > now + 60_000) invalid("Quota observation too far in the future");
}

type EarlyReset = (account: sql.QuotaAccount, observedAt: C.Instant, evidenceRef: C.Id) => boolean;

// A delayed poll can still have a newer reading for one window. Never date a retained window by that poll.
async function observe(
  tx: Tx,
  project: string,
  value: C.QuotaObservation,
  earlyReset?: EarlyReset,
): Promise<C.ObservationDisposition> {
  const input = structuredClone(value);
  if (!C.validateContract("urn:factory:usage:QuotaObservation:1", input).ok) invalid("Invalid quota observation");
  const { provider, providerAccountRef, observedAt } = input;
  const account = await lockQuotaAccount(tx, project, { provider, providerAccountRef });
  await checkTime(tx, observedAt);
  const currentRevision = account.revision;
  if (input.variant === "unavailable" || !input.windows.length) {
    if (account.unavailableAt === observedAt) return { variant: "duplicate", currentRevision };
    if (
      (account.unavailableAt && account.unavailableAt > observedAt) ||
      account.readings.some((r) => r.observedAt >= observedAt)
    )
      return { variant: "superseded", currentRevision };
    account.unavailableAt = observedAt;
  } else {
    const { evidenceRef, measurementQuality } = input;
    const readings = new Map(account.readings.map((r) => [r.window.kind, r]));
    let changed = false;
    let duplicate = true;
    for (const window of input.windows) {
      const prior = readings.get(window.kind);
      if (prior?.evidenceRef === evidenceRef) continue;
      duplicate = false;
      const supersededByPlan =
        window.kind === "usage"
          ? [...readings.values()].some((r) => r.observedAt >= observedAt)
          : window.kind !== "overage" && (readings.get("usage")?.observedAt ?? "") >= observedAt;
      if (supersededByPlan || (prior && prior.observedAt >= observedAt)) continue;
      readings.set(window.kind, { window, observedAt, evidenceRef, measurementQuality });
      changed = true;
    }
    if (!changed) return { variant: duplicate ? "duplicate" : "superseded", currentRevision };
    const hasUsage = input.windows.some((w) => w.kind === "usage");
    const hasTimeWindow = input.windows.some((w) => w.kind !== "usage" && w.kind !== "overage");
    for (const [kind, existing] of readings) {
      if (existing.observedAt >= observedAt) continue;
      if ((hasUsage && kind !== "usage") || (hasTimeWindow && kind === "usage")) readings.delete(kind);
    }
    account.readings = [...readings.values()];
    const { limit } = account;
    if (
      limit?.retryAt &&
      limit.observedAt < observedAt &&
      observedAt < limit.retryAt &&
      earlyReset?.(structuredClone(account), observedAt, evidenceRef)
    )
      account.limit = { ...limit, retryAt: observedAt, earlyTrial: true };
  }
  return { variant: "accepted", revision: await save(tx, account) };
}

export const recordQuotaActivity = recordActivityWith(
  (tx, project) => ({
    observe: (value: C.QuotaObservation, earlyReset?: EarlyReset) => observe(tx, project, value, earlyReset),
    async retry(
      query: C.QuotaQuery,
      cause: "limit" | "outage",
      decide: (current: sql.QuotaAccount) => sql.QuotaRetry | undefined,
    ) {
      if (cause !== "limit" && cause !== "outage") invalid("Invalid quota retry cause");
      const account = await lockQuotaAccount(tx, project, query);
      const next = decide(structuredClone(account));
      if (next === undefined) return account.revision;
      const { observedAt, retryAt, consecutiveFailures } = next;
      const retry = { observedAt, retryAt, consecutiveFailures };
      if (!sql.validRetry(retry)) invalid("Invalid quota retry");
      await checkTime(tx, observedAt);
      const prior = account[cause];
      if (prior && prior.observedAt > observedAt) return account.revision;
      if (prior?.observedAt === observedAt) {
        if (prior.consecutiveFailures > consecutiveFailures) return account.revision;
        const extendsWait = retryAt && prior.retryAt && retryAt > prior.retryAt;
        if (prior.consecutiveFailures === consecutiveFailures && !extendsWait) return account.revision;
      }
      account[cause] = retry;
      return save(tx, account);
    },
  }),
  "area_first",
);
