import type { ProjectId, QuotaObservation, QuotaQuery, QuotaTurn, WorkerStatus } from "@acharapakha/factory-contracts";
import { ActivityFailure, condition, log, patched } from "@temporalio/workflow";
import { type declaredCalls, requireValid } from "./io.ts";

type Calls = ReturnType<typeof declaredCalls>;

export function accountOf({ provider, providerAccountRef }: QuotaQuery): QuotaQuery {
  return { provider, providerAccountRef };
}

export function sameAccount(a: QuotaQuery, b: QuotaQuery) {
  return a.provider === b.provider && a.providerAccountRef === b.providerAccountRef;
}

export function quotaActivities(io: Calls, projectId: ProjectId, interrupted: () => boolean) {
  // Choose the command order once per history, before the first turn.
  const fenceFirst = patched("fence-before-quota");
  // Replay rebuilds deferred writes from the journal replies. For a write already in flight, rejoin the
  // original activity after the fence so its retries keep the same turn identity and observation time.
  const pending: (() => Promise<void>)[] = [];
  async function schedule(work: () => Promise<void>, defer = false) {
    if (!fenceFirst) return work();
    if (defer || interrupted()) {
      pending.push(work);
      return;
    }
    let done = false;
    const writing = work().finally(() => {
      done = true;
    });
    await condition(() => done || interrupted());
    if (done) await writing;
    else pending.push(() => writing);
  }

  async function afterFence() {
    await Promise.all(pending.splice(0).map((write) => write()));
  }

  async function observe(account: QuotaQuery, reading: QuotaObservation) {
    try {
      requireValid(sameAccount(account, reading));
      await io.observe(reading);
    } catch (error) {
      if (!fenceFirst) throw error;
      log.warn("The quota reading could not be stored", { provider: account.provider, observedAt: reading.observedAt });
    }
  }

  async function poll(hostId: string, account: QuotaQuery) {
    let reading: QuotaObservation;
    try {
      reading = await io.pollQuota(hostId)({ projectId, ...account });
    } catch (error) {
      // A missed poll supplies no evidence for or against admission.
      if (!(error instanceof ActivityFailure) && !fenceFirst) throw error;
      log.warn("The quota poll failed", { provider: account.provider, hostId });
      reading = { ...account, observedAt: new Date().toISOString(), variant: "unavailable" };
    }
    await observe(account, reading);
  }

  async function refresh(hostId: string, account: QuotaQuery) {
    const state = await io.quotaState(account);
    requireValid(sameAccount(account, state));
    if (state.freshness !== "fresh") await schedule(() => poll(hostId, account));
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

  // Never send the parent back to choose from a chain that may still show this account as available.
  let blockFailed = false;
  async function record(hostId: string, pollable: boolean, turn: Omit<QuotaTurn, "observedAt">) {
    try {
      await io.recordQuotaTurn({ ...turn, observedAt: new Date().toISOString() });
    } catch (error) {
      if (!fenceFirst) throw error;
      if (turn.outcome !== "success") blockFailed = true;
      log.warn("The turn's quota outcome could not be stored", {
        fence: turn.fence,
        logicalTurn: turn.logicalTurn,
        outcome: turn.outcome,
      });
    }
    if (pollable && turn.outcome !== "success") await poll(hostId, turn.account);
  }

  return {
    beforeChoice,
    blockFailed: () => blockFailed,
    afterFence,
    pending: () => pending.length > 0,
    observe: (account: QuotaQuery, reading: QuotaObservation, defer: boolean) =>
      schedule(() => observe(account, reading), defer),
    record: (hostId: string, pollable: boolean, turn: Omit<QuotaTurn, "observedAt">, defer: boolean) =>
      schedule(() => record(hostId, pollable, turn), defer),
    poll: (hostId: string, account: QuotaQuery) => schedule(() => poll(hostId, account)),
  };
}
