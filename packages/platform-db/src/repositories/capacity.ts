import {
  type AdmissionRequest,
  type ReleaseDisposition,
  type SlotDisposition,
  type SlotRelease,
  validateContract,
  validateId,
  validateInstant,
} from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import type { ProjectContext } from "../bindings.ts";
import * as sql from "../statements/capacity.ts";
import * as quota from "../statements/quota.ts";
import { shareFence } from "../statements/runs.ts";
import type { Tx } from "../transaction.ts";
import { rejectNul, repository } from "./activity.ts";
import { labelCursor } from "./evidence.ts";
import { agentLimit, policy } from "./intakes.ts";
import { conflict, invalid, revoked, stale, superseded } from "./refusal.ts";
import { runtimeReleaseOf } from "./releases.ts";
import { assertFence } from "./runs.ts";

export interface CapacityPoolInput {
  poolId: string;
  hostId: string;
  profileId: string;
  provider: string;
  providerAccountRef: string;
  totalSlots: number;
  updatedAt: string;
}

export interface AdmitCapacityOptions {
  reservationId: string;
  grantedAt: string;
  hostId?: string;
  allowance?(
    account: quota.QuotaAccount | undefined,
    now: string,
  ): { block: { retryAt: string } | undefined; trial: boolean };
}

export async function recordCapacityPool(ctx: ProjectContext, value: CapacityPoolInput) {
  const { poolId, hostId, profileId, provider, providerAccountRef, totalSlots, updatedAt } = value;
  if (
    ![poolId, hostId, profileId, provider, providerAccountRef].every((id) => validateId(id)) ||
    !Number.isSafeInteger(totalSlots) ||
    totalSlots < 1 ||
    !validateInstant(updatedAt)
  )
    invalid("Invalid capacity pool");
  return repository(ctx).run(async (tx) => {
    await labelCursor(tx);
    const [pool] = await tx.query(
      sql.savePool,
      ctx.projectId,
      poolId,
      hostId,
      profileId,
      provider,
      providerAccountRef,
      totalSlots,
      updatedAt,
    );
    if (!pool) conflict();
    return pool;
  });
}

export async function readCapacityPools(ctx: ProjectContext, profileId: string, hostId?: string) {
  if (!validateId(profileId) || (hostId !== undefined && !validateId(hostId))) invalid("Invalid capacity pool query");
  return repository(ctx).run((tx) => tx.query(sql.pools, profileId, hostId ?? null));
}

/** Whether an item other than those that have a place could use one now. */
async function firstPlaceWaiting(
  tx: Tx,
  placed: readonly string[],
  allowance: AdmitCapacityOptions["allowance"],
  now: string,
) {
  for (const { provider, providerAccountRef, busy } of await tx.query(sql.waitingAccounts, placed)) {
    if (!allowance) return true;
    const [account] = await tx.query(quota.read, provider, providerAccountRef);
    const { block, trial } = allowance(account, now);
    if (!block && !(trial && busy)) return true;
  }
  return false;
}

export async function admitCapacitySlot(
  ctx: ProjectContext,
  value: AdmissionRequest,
  { reservationId, grantedAt, hostId, allowance }: AdmitCapacityOptions,
): Promise<SlotDisposition> {
  const request = structuredClone(value);
  rejectNul(request);
  if (
    !validateContract("urn:factory:scheduling:AdmissionRequest:1", request, { projectId: ctx.projectId }).ok ||
    request.projectId !== ctx.projectId ||
    !validateId(reservationId) ||
    !validateInstant(grantedAt) ||
    (hostId !== undefined && !validateId(hostId))
  )
    invalid("Invalid capacity admission request");

  const { requestId, runId, profileId, fence } = request;
  const hash = digest({ ...request, fence: { ...fence }, hostId: hostId ?? null }).slice(7);
  const unavailable = { variant: "unavailable", reason: "no_slot" } as const;
  return repository(ctx).run<SlotDisposition>(async (tx) => {
    // The fence comes before the label lock, as in a run transition.
    if ((await assertFence(tx, fence)).ended) superseded();
    await labelCursor(tx);
    const [row] = await tx.query(sql.reservation, requestId);
    if (
      row &&
      (row.runId !== runId ||
        row.attemptId !== fence.attemptId ||
        row.generation !== fence.generation ||
        (row.digest !== null && row.digest !== hash))
    )
      conflict();
    if (!row?.digest)
      await tx.query(sql.remember, ctx.projectId, requestId, runId, fence.attemptId, fence.generation, hash);
    if (row?.released) return unavailable;
    if (row?.reservationId && row.hostId)
      return {
        variant: "granted",
        reservationIds: [row.reservationId],
        generation: row.generation,
        hostId: row.hostId,
      };

    const [last] = await tx.query(sql.lastGrant, runId);
    if (
      last &&
      (last.generation > fence.generation ||
        (last.generation === fence.generation && last.attemptId !== fence.attemptId))
    )
      superseded();
    if (last?.held) return { ...unavailable, heldBy: [runId] };
    if (last && hostId !== undefined && last.hostId !== hostId) return unavailable;
    const host = last?.hostId ?? hostId ?? null;
    let trialAccount: { provider: string; providerAccountRef: string } | undefined;
    if (allowance) {
      const [manifest] = await tx.query(sql.admissionRuntime, runId, request.assignmentId, profileId);
      if (!manifest) stale("The run has no current stage selection");
      const release = await runtimeReleaseOf(tx, manifest);
      if (release?.revoked) revoked();
      const profile = release?.manifest.profiles.find((p) => p.profileId === profileId);
      const [only, ...others] = await tx.query(sql.pools, profileId, host);
      if (!only || others.length || only.provider !== profile?.provider) invalid("Invalid profile pool");
      const { provider, providerAccountRef, hostId } = only;
      const [account] = await tx.query(quota.read, provider, providerAccountRef);
      const { block, trial } = allowance(account, grantedAt);
      if (block) return { variant: "binding_exhausted", providerAccountRef, hostId, resetsAt: block.retryAt };
      if (trial) trialAccount = only;
    }
    const wait = async (heldBy: (typeof runId)[]) => {
      if (!row?.hostId) await tx.query(sql.waitPool, requestId, profileId, host);
      return heldBy.length ? { ...unavailable, heldBy } : unavailable;
    };
    // The update looks for running agents and then stops the factory. One that began in between would be interrupted.
    if (repository(ctx).updateBegun()) return wait([]);
    const { limit, installed } = await agentLimit(tx, (await policy(tx)).maxOpen);
    const holders = await tx.query(
      sql.holders,
      profileId,
      host,
      trialAccount?.provider ?? null,
      trialAccount?.providerAccountRef ?? null,
    );
    for (const holder of holders)
      if (holder.ended) await tx.query(sql.release, holder.requestId, grantedAt, "run_ended");
    const running = holders.filter((h) => !h.ended);
    if (running.length >= limit) return wait(running.map((h) => h.runId));
    const heldBy = running.filter((h) => h.competing).map((h) => h.runId);
    if (trialAccount && heldBy.length) return wait(heldBy);
    const [pool] = await tx.query(sql.available, profileId, host);
    if (!pool) return wait(heldBy);

    // After lowering the limit, fewer turns may run at once. One that waits must not keep the next run
    // of another from starting, as long as the host has room for both.
    const residents = await tx.query(sql.residents);
    const returning = residents.includes(runId);
    const active = running.map((h) => h.runId);
    const occupied = returning ? active : [...residents, ...active];
    if (!returning) {
      const room = occupied.length < limit;
      if (!room && (occupied.length >= installed || !(await tx.query(sql.continuesItem, runId))[0]))
        return wait(occupied);

      // Before assembly the workflow's helper assignment is already known. A second place must be spare,
      // even when a continuation could otherwise start alongside a resident after the limit was lowered.
      if (occupied.length && /^helper-.+-[0-9]+$/.test(request.assignmentId)) {
        const items = await tx.query(sql.itemsOfRuns, [runId, ...occupied]);
        const own = items.find((i) => i.runId === runId)?.itemId;
        const placed = items.filter((i) => i.runId !== runId).map((i) => i.itemId);
        if (own && placed.includes(own) && (!room || (await firstPlaceWaiting(tx, placed, allowance, grantedAt))))
          return wait(occupied);
      }
    }
    // All projects share the places of the host. One with nothing at work gets its first even when they are full.
    if (occupied.length && occupied.length + ((await tx.query(sql.agentsOfOthers, pool.hostId))[0] ?? 0) >= installed)
      return wait(occupied);
    if (!(await tx.query(sql.grantSlot, requestId, reservationId, pool.poolId, grantedAt))[0]) conflict();
    return { variant: "granted", reservationIds: [reservationId], generation: fence.generation, hostId: pool.hostId };
  });
}

export async function releaseCapacitySlot(
  ctx: ProjectContext,
  value: SlotRelease,
  releasedAt: string,
): Promise<ReleaseDisposition> {
  const request = structuredClone(value);
  rejectNul(request);
  if (
    !validateContract("urn:factory:scheduling:SlotRelease:1", request, { projectId: ctx.projectId }).ok ||
    request.projectId !== ctx.projectId ||
    !validateInstant(releasedAt)
  )
    invalid("Invalid capacity release request");
  const { requestId, runId, fence, reservationIds, generation, reason } = request;
  return repository(ctx).run<ReleaseDisposition>(async (tx) => {
    // Order a late release against a recovery in the same order as a grant.
    await tx.query(shareFence, runId);
    await labelCursor(tx);
    const [row] = await tx.query(sql.reservation, requestId);
    if (!row) {
      if (reservationIds) conflict();
      await tx.query(sql.remember, ctx.projectId, requestId, runId, fence.attemptId, fence.generation, null);
    } else {
      if (row.runId !== runId) conflict();
      if (fence.generation < row.generation || (generation !== undefined && generation < row.generation))
        return { variant: "stale_generation", currentGeneration: row.generation };
      // Recovery keeps the reservation ID and grant generation. Its release needs the latest
      // attempt fence, even if a stop has since revoked that attempt.
      const owner = row.reservationId ? (await tx.query(sql.lastAttempt, runId))[0] : row;
      if (!owner) conflict();
      if (fence.generation < owner.generation)
        return { variant: "stale_generation", currentGeneration: owner.generation };
      if (
        fence.attemptId !== owner.attemptId ||
        fence.generation !== owner.generation ||
        (reservationIds &&
          (generation !== row.generation || reservationIds.length !== 1 || reservationIds[0] !== row.reservationId))
      )
        conflict();
      if (row.released) return { variant: "already_released" };
    }
    await tx.query(sql.release, requestId, releasedAt, reason ?? null);
    return { variant: "released" };
  });
}
