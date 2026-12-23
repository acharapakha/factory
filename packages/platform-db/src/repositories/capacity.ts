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
import { rejectNul, repository } from "./activity.ts";
import { labelCursor } from "./evidence.ts";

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
}

export async function recordCapacityPool(ctx: ProjectContext, value: CapacityPoolInput) {
  const { poolId, hostId, profileId, provider, providerAccountRef, totalSlots, updatedAt } = value;
  if (
    ![poolId, hostId, profileId, provider, providerAccountRef].every((id) => validateId(id)) ||
    !Number.isSafeInteger(totalSlots) ||
    totalSlots < 1 ||
    !validateInstant(updatedAt)
  )
    throw new Error("Invalid capacity pool");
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
    if (!pool) throw new Error("IDEMPOTENCY_CONFLICT");
    return pool;
  });
}

export async function readCapacityPools(ctx: ProjectContext, profileId: string, hostId?: string) {
  if (!validateId(profileId) || (hostId !== undefined && !validateId(hostId)))
    throw new Error("Invalid capacity pool query");
  return repository(ctx).run((tx) => tx.query(sql.pools, profileId, hostId ?? null));
}

export async function admitCapacitySlot(
  ctx: ProjectContext,
  value: AdmissionRequest,
  { reservationId, grantedAt, hostId }: AdmitCapacityOptions,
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
    throw new Error("Invalid capacity admission request");

  const { requestId, runId, profileId, fence } = request;
  const hash = digest({ ...request, fence: { ...fence }, hostId: hostId ?? null }).slice(7);
  const unavailable = { variant: "unavailable", reason: "no_slot" } as const;
  return repository(ctx).run<SlotDisposition>(async (tx) => {
    await labelCursor(tx);
    const [row] = await tx.query(sql.reservation, requestId);
    if (
      row &&
      (row.runId !== runId ||
        row.attemptId !== fence.attemptId ||
        row.generation !== fence.generation ||
        (row.digest !== null && row.digest !== hash))
    )
      throw new Error("IDEMPOTENCY_CONFLICT");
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
      throw new Error("attempt_superseded");
    if (last && (last.held || (hostId !== undefined && last.hostId !== hostId))) return unavailable;
    const [pool] = await tx.query(sql.available, profileId, last?.hostId ?? hostId ?? null);
    if (!pool) return unavailable;
    if (!(await tx.query(sql.grantSlot, requestId, reservationId, pool.poolId, grantedAt))[0])
      throw new Error("IDEMPOTENCY_CONFLICT");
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
    throw new Error("Invalid capacity release request");
  const { requestId, runId, fence, reservationIds, generation, reason } = request;
  return repository(ctx).run<ReleaseDisposition>(async (tx) => {
    await labelCursor(tx);
    const [row] = await tx.query(sql.reservation, requestId);
    if (!row) {
      if (reservationIds) throw new Error("IDEMPOTENCY_CONFLICT");
      await tx.query(sql.remember, ctx.projectId, requestId, runId, fence.attemptId, fence.generation, null);
    } else {
      if (row.runId !== runId) throw new Error("IDEMPOTENCY_CONFLICT");
      if (fence.generation < row.generation || (generation !== undefined && generation < row.generation))
        return { variant: "stale_generation", currentGeneration: row.generation };
      if (
        fence.attemptId !== row.attemptId ||
        fence.generation !== row.generation ||
        (reservationIds &&
          (generation !== row.generation || reservationIds.length !== 1 || reservationIds[0] !== row.reservationId))
      )
        throw new Error("IDEMPOTENCY_CONFLICT");
      if (row.released) return { variant: "already_released" };
    }
    await tx.query(sql.release, requestId, releasedAt, reason ?? null);
    return { variant: "released" };
  });
}
