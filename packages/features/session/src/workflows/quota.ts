import type { ProjectId, QuotaObservation, QuotaQuery, QuotaTurn, WorkerStatus } from "@acharapakha/factory-contracts";
import { ActivityFailure } from "@temporalio/workflow";
import { type declaredCalls, requireValid } from "./io.ts";

type Calls = ReturnType<typeof declaredCalls>;

export function accountOf({ provider, providerAccountRef }: QuotaQuery): QuotaQuery {
  return { provider, providerAccountRef };
}

export function sameAccount(a: QuotaQuery, b: QuotaQuery) {
  return a.provider === b.provider && a.providerAccountRef === b.providerAccountRef;
}

export function quotaActivities(io: Calls, projectId: ProjectId) {
  async function observe(account: QuotaQuery, reading: QuotaObservation) {
    requireValid(sameAccount(account, reading));
    await io.observe(reading);
  }

  async function poll(hostId: string, account: QuotaQuery) {
    let reading: QuotaObservation;
    try {
      reading = await io.pollQuota(hostId)({ projectId, ...account });
    } catch (error) {
      // A missed poll supplies no evidence for or against admission.
      if (!(error instanceof ActivityFailure)) throw error;
      reading = { ...account, observedAt: new Date().toISOString(), variant: "unavailable" };
    }
    await observe(account, reading);
  }

  async function refresh(hostId: string, account: QuotaQuery) {
    const state = await io.quotaState(account);
    requireValid(sameAccount(account, state));
    if (state.freshness !== "fresh") await poll(hostId, account);
  }

  async function beforeChoice(status: WorkerStatus, chain: readonly string[], polled?: QuotaQuery) {
    const accounts: QuotaQuery[] = [];
    for (const profile of status.profiles) {
      if (profile.variant !== "ready" || !profile.pollQuota || !chain.includes(profile.profileId)) continue;
      if (!accounts.some((a) => sameAccount(a, profile))) accounts.push(accountOf(profile));
    }
    // A slot refusal can name a different quota host. Its poll just finished on the way out of suspension.
    await Promise.all(accounts.filter((a) => !polled || !sameAccount(a, polled)).map((a) => refresh(status.hostId, a)));
    return accounts;
  }

  async function record(hostId: string, pollable: boolean, turn: Omit<QuotaTurn, "observedAt">) {
    await io.recordQuotaTurn({ ...turn, observedAt: new Date().toISOString() });
    if (pollable && turn.outcome !== "success") await poll(hostId, turn.account);
  }

  return { beforeChoice, observe, record, poll };
}
