import {
  type AdmissionRequest,
  checkRules,
  checkUsageCorrections,
  type ObservationDisposition,
  type QuotaObservation,
  type QuotaQuery,
  type QuotaState,
  type ReleaseDisposition,
  type SlotDisposition,
  type SlotRelease,
  type UsageEntry,
  validateAdmissionRequest,
  validateId,
  validateInstant,
  validateObservationDisposition,
  validateQuotaObservation,
  validateQuotaQuery,
  validateReleaseDisposition,
  validateRunId,
  validateSlotDisposition,
  validateSlotRelease,
  validateUsageEntry,
} from "@acharapakha/factory-contracts";
import { digest, type JsonValue } from "@acharapakha/factory-contracts/digest";
import type { ProjectContext } from "../bindings.ts";
import { reservationState } from "../migrations/capacity.ts";
import * as sql from "../statements/capacity.ts";
import { recordActivityWith, rejectNul, repository } from "./activity.ts";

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

export interface QuotaObservationOptions {
  freshness?: QuotaState["freshness"];
  reservation?: QuotaState["reservation"];
}

function deriveAvailability(observation: QuotaObservation): QuotaState["availability"] {
  if (observation.variant === "unavailable") return "unavailable";
  if (observation.windows.some((w) => w.limitReached || w.remaining === 0)) return "limited";
  return observation.windows.length > 0 ? "available" : "unknown";
}

function earliestReset(windows: readonly { resetsAt?: string; limitReached: boolean }[]): string | undefined {
  let best: string | undefined;
  for (const w of windows) {
    if (!w.resetsAt) continue;
    if (best === undefined || w.resetsAt < best) best = w.resetsAt;
  }
  return best;
}

export async function recordCapacityPool(ctx: ProjectContext, value: CapacityPoolInput): Promise<sql.StoredPool> {
  const input = structuredClone(value);
  rejectNul(input);
  if (
    !validateId(input.poolId) ||
    !validateId(input.hostId) ||
    !validateId(input.profileId) ||
    !validateId(input.provider) ||
    !validateId(input.providerAccountRef) ||
    !Number.isSafeInteger(input.totalSlots) ||
    input.totalSlots < 1 ||
    !validateInstant(input.updatedAt)
  )
    throw new Error("Invalid capacity pool");
  await repository(ctx).run((tx) =>
    tx.query(
      sql.upsertPool,
      ctx.projectId,
      input.poolId,
      input.hostId,
      input.profileId,
      input.provider,
      input.providerAccountRef,
      input.totalSlots,
      input.updatedAt,
    ),
  );
  return {
    poolId: input.poolId,
    hostId: input.hostId,
    profileId: input.profileId,
    provider: input.provider,
    providerAccountRef: input.providerAccountRef,
    totalSlots: input.totalSlots,
  };
}

// Answer only pools matching the exact profileId requested, never substituting another profile.
export async function readCapacityPools(
  ctx: ProjectContext,
  profileId: string,
  hostId?: string,
): Promise<readonly sql.StoredPool[]> {
  if (!validateId(profileId) || (hostId !== undefined && !validateId(hostId))) {
    throw new Error("Invalid capacity pool query");
  }
  return repository(ctx).run((tx) => tx.query(sql.readPoolsForProfile, profileId, hostId ?? null));
}

export async function admitCapacitySlot(
  ctx: ProjectContext,
  requestInput: AdmissionRequest,
  optionsInput: AdmitCapacityOptions,
): Promise<SlotDisposition> {
  const [request, options] = structuredClone([requestInput, optionsInput] as const);
  rejectNul(request);
  rejectNul(options);
  if (
    !validateAdmissionRequest(request) ||
    request.projectId !== ctx.projectId ||
    checkRules(request, { projectId: ctx.projectId }).length > 0 ||
    !validateId(options.reservationId) ||
    !validateInstant(options.grantedAt) ||
    (options.hostId !== undefined && !validateId(options.hostId))
  )
    throw new Error("Invalid capacity admission request");

  const requestHash = digest({ ...request, fence: { ...request.fence } });
  const requestDigestBytes = Buffer.from(requestHash.slice(7), "hex");

  const disposition = await repository(ctx).run<SlotDisposition>(async (tx) => {
    const [prior] = await tx.query(sql.readReservationByRequest, request.requestId);
    if (prior) {
      if (prior.requestDigest !== requestHash) throw new Error("IDEMPOTENCY_CONFLICT");
      return {
        variant: "granted",
        reservationIds: [prior.reservationId],
        generation: prior.generation,
        hostId: prior.hostId,
      };
    }

    const [runHost] = await tx.query(sql.readRunHost, request.runId);
    if (runHost !== undefined && options.hostId !== undefined && runHost !== options.hostId) {
      return { variant: "unavailable", reason: "no_slot" };
    }
    const targetHost = runHost ?? options.hostId ?? null;

    // Lock order: capacity_pools (by pool_id) -> quota_accounts -> capacity_reservations.
    const pools = await tx.query(sql.lockPoolsForProfile, request.profileId, targetHost);
    if (!pools.length) return { variant: "unavailable", reason: "no_slot" };

    const [raced] = await tx.query(sql.readReservationByRequest, request.requestId);
    if (raced) {
      if (raced.requestDigest !== requestHash) throw new Error("IDEMPOTENCY_CONFLICT");
      return {
        variant: "granted",
        reservationIds: [raced.reservationId],
        generation: raced.generation,
        hostId: raced.hostId,
      };
    }

    let exhausted: Extract<SlotDisposition, { variant: "binding_exhausted" }> | undefined;
    for (const pool of pools) {
      if (pool.profileId !== request.profileId) continue;
      const [account] = await tx.query(sql.lockQuotaAccountForShare, pool.provider, pool.providerAccountRef);
      if (account && (account.availability === "limited" || account.availability === "unavailable")) {
        const windows = await tx.query(sql.readUsageWindows, pool.provider, pool.providerAccountRef, account.revision);
        const resetsAt = earliestReset(windows);
        exhausted ??= {
          variant: "binding_exhausted",
          hostId: pool.hostId,
          providerAccountRef: pool.providerAccountRef,
          ...(resetsAt !== undefined ? { resetsAt } : {}),
        };
        continue;
      }
      const [active = 0] = await tx.query(sql.countActiveReservations, pool.poolId);
      if (active >= pool.totalSlots) continue;

      const inserted = (
        await tx.query(
          sql.insertReservation,
          ctx.projectId,
          options.reservationId,
          request.requestId,
          requestDigestBytes,
          pool.poolId,
          pool.hostId,
          request.profileId,
          request.runId,
          request.assignmentId,
          request.fence.generation,
          request.fence.attemptId,
          reservationState.held,
          null,
          options.grantedAt,
          null,
        )
      )[0];
      if (!inserted) {
        const [existing] = await tx.query(sql.readReservationByRequest, request.requestId);
        if (!existing || existing.requestDigest !== requestHash) throw new Error("IDEMPOTENCY_CONFLICT");
        return {
          variant: "granted",
          reservationIds: [existing.reservationId],
          generation: existing.generation,
          hostId: existing.hostId,
        };
      }
      return {
        variant: "granted",
        reservationIds: [options.reservationId],
        generation: request.fence.generation,
        hostId: pool.hostId,
      };
    }
    return exhausted ?? { variant: "unavailable", reason: "no_slot" };
  });

  if (!validateSlotDisposition(disposition)) throw new Error("Invalid slot disposition");
  return disposition;
}

export async function releaseCapacitySlot(
  ctx: ProjectContext,
  releaseInput: SlotRelease,
  releasedAt: string,
): Promise<ReleaseDisposition> {
  const request = structuredClone(releaseInput);
  rejectNul(request);
  if (
    !validateSlotRelease(request) ||
    request.projectId !== ctx.projectId ||
    checkRules(request, { projectId: ctx.projectId }).length > 0 ||
    !validateInstant(releasedAt)
  )
    throw new Error("Invalid capacity release request");

  const disposition = await repository(ctx).run<ReleaseDisposition>(async (tx) => {
    // Releases lock only capacity_reservations by request_id, never capacity_pools.
    const [row] = await tx.query(sql.lockReservationByRequest, request.requestId);
    if (!row) return { variant: "already_released" };
    if (row.runId !== request.runId) throw new Error("IDEMPOTENCY_CONFLICT");
    if (
      request.reservationIds !== undefined &&
      (request.reservationIds.length !== 1 || request.reservationIds[0] !== row.reservationId)
    ) {
      throw new Error("IDEMPOTENCY_CONFLICT");
    }
    const effectiveGeneration = request.generation ?? request.fence.generation;
    if (effectiveGeneration < row.generation || request.fence.generation < row.generation) {
      return { variant: "stale_generation", currentGeneration: row.generation };
    }
    if (request.generation !== undefined && request.generation > row.generation) {
      throw new Error("IDEMPOTENCY_CONFLICT");
    }
    if (row.state === reservationState.released) return { variant: "already_released" };
    const updated = (
      await tx.query(
        sql.releaseReservationRow,
        row.reservationId,
        request.reason ?? null,
        releasedAt,
        effectiveGeneration,
      )
    )[0];
    return updated ? { variant: "released" } : { variant: "already_released" };
  });

  if (!validateReleaseDisposition(disposition)) throw new Error("Invalid release disposition");
  return disposition;
}

export async function recordQuotaObservation(
  ctx: ProjectContext,
  observationInput: QuotaObservation,
  optionsInput: QuotaObservationOptions = {},
): Promise<ObservationDisposition> {
  const [observation, options] = structuredClone([observationInput, optionsInput] as const);
  rejectNul(observation);
  rejectNul(options);
  if (!validateQuotaObservation(observation) || checkRules(observation).length > 0) {
    throw new Error("Invalid quota observation");
  }
  if (observation.variant === "observed") {
    const kinds = new Set<string>();
    for (const w of observation.windows) {
      if (kinds.has(w.kind)) throw new Error("Duplicate quota window kind");
      kinds.add(w.kind);
    }
  }
  const obsHash = digest(
    observation.variant === "observed"
      ? { ...observation, windows: observation.windows.map((w) => ({ ...w })) }
      : { ...observation },
  );
  const obsDigestBytes = Buffer.from(obsHash.slice(7), "hex");

  const disposition = await repository(ctx).run<ObservationDisposition>(async (tx) => {
    // Lock order: quota_accounts -> usage_windows (ordered by window_kind).
    const [current] = await tx.query(
      sql.lockQuotaAccountForUpdate,
      observation.provider,
      observation.providerAccountRef,
    );
    if (current) {
      if (current.observationDigest === obsHash) {
        return { variant: "duplicate", currentRevision: current.revision };
      }
      if (observation.observedAt <= current.observedAt) {
        return { variant: "superseded", currentRevision: current.revision };
      }
    }
    const nextRevision = (current?.revision ?? 0) + 1;
    const availability = deriveAvailability(observation);
    const freshness = options.freshness ?? (observation.variant === "observed" ? "fresh" : "unknown");
    const reservation = options.reservation ?? current?.reservation ?? "concurrency_only";
    const origin = observation.variant === "observed" ? observation.origin : "rpc";
    const measurementQuality = observation.variant === "observed" ? observation.measurementQuality : "reported";
    const evidenceRef =
      observation.variant === "observed" ? observation.evidenceRef : (current?.evidenceRef ?? "unavailable");

    await tx.query(
      sql.upsertQuotaAccount,
      ctx.projectId,
      observation.provider,
      observation.providerAccountRef,
      nextRevision,
      observation.observedAt,
      origin,
      freshness,
      measurementQuality,
      availability,
      reservation,
      evidenceRef,
      obsDigestBytes,
    );

    if (observation.variant === "observed") {
      // Replace each window snapshot at the new revision; overlapping windows are never summed.
      const sorted = [...observation.windows].sort((a, b) => a.kind.localeCompare(b.kind));
      for (const w of sorted) {
        await tx.query(
          sql.upsertUsageWindow,
          ctx.projectId,
          observation.provider,
          observation.providerAccountRef,
          w.kind,
          nextRevision,
          w.unit,
          w.remaining !== undefined ? JSON.stringify(w.remaining) : null,
          w.resetsAt ?? null,
          w.limitReached,
        );
      }
    }
    return { variant: "accepted", revision: nextRevision };
  });

  if (!validateObservationDisposition(disposition)) throw new Error("Invalid observation disposition");
  return disposition;
}

export async function readQuotaState(ctx: ProjectContext, queryInput: QuotaQuery): Promise<QuotaState | undefined> {
  const query = structuredClone(queryInput);
  if (!validateQuotaQuery(query)) throw new Error("Invalid quota query");
  return repository(ctx).run(async (tx) => {
    const [account] = await tx.query(sql.readQuotaAccountRow, query.provider, query.providerAccountRef);
    if (!account) return undefined;
    const windows = await tx.query(sql.readUsageWindows, query.provider, query.providerAccountRef, account.revision);
    return sql.buildQuotaState(account, windows);
  });
}

const usageActivity = recordActivityWith((tx, project) => ({
  async appendUsage(entry: UsageEntry, recordedAt: string): Promise<string> {
    if (entry.correctionOf !== undefined) {
      const [target] = await tx.query(sql.lockUsageEntryForUpdate, entry.correctionOf);
      if (!target) throw new Error("MISSING_CORRECTION_TARGET");
      const violations = checkUsageCorrections([target, entry]);
      if (violations.length > 0) throw new Error(violations[0]?.what ?? "Invalid usage correction");
    }
    const inserted = (
      await tx.query(
        sql.insertUsageEntry,
        project,
        entry.usageId,
        entry.itemId,
        entry.runId,
        entry.attemptId ?? null,
        entry.providerAccountRef,
        entry.observationRef,
        entry.quantity,
        entry.unit,
        entry.cost !== undefined ? JSON.stringify(entry.cost) : null,
        entry.measurementQuality,
        entry.correctionOf ?? null,
        recordedAt,
      )
    )[0];
    if (!inserted) {
      const [existing] = await tx.query(sql.readUsageEntry, entry.usageId);
      const usageJson = (u: UsageEntry): JsonValue => {
        const out: Record<string, JsonValue> = {
          usageId: u.usageId,
          projectId: u.projectId,
          itemId: u.itemId,
          runId: u.runId,
          providerAccountRef: u.providerAccountRef,
          observationRef: u.observationRef,
          quantity: u.quantity,
          unit: u.unit,
          measurementQuality: u.measurementQuality,
        };
        if (u.attemptId !== undefined) out.attemptId = u.attemptId;
        if (u.cost !== undefined) out.cost = { ...u.cost };
        if (u.correctionOf !== undefined) out.correctionOf = u.correctionOf;
        return out;
      };
      if (!existing || digest(usageJson(existing)) !== digest(usageJson(entry)))
        throw new Error("IDEMPOTENCY_CONFLICT");
    }
    return entry.usageId;
  },
}));

export async function recordUsageEntry(
  ctx: ProjectContext,
  identity: { workflowId: string; effectSeq: number },
  entryInput: UsageEntry,
  recordedAt: string,
): Promise<string> {
  const entry = structuredClone(entryInput);
  rejectNul(entry);
  if (
    !validateUsageEntry(entry) ||
    entry.projectId !== ctx.projectId ||
    checkRules(entry, { projectId: ctx.projectId }).length > 0 ||
    !validateInstant(recordedAt)
  )
    throw new Error("Invalid usage entry");
  const result = await usageActivity(
    ctx,
    { ...identity, operation: "usage.recordEntry", input: { entry, recordedAt } as unknown as JsonValue },
    async ({ area }) => ({ result: await area.appendUsage(entry, recordedAt) }),
  );
  if (result !== entry.usageId) throw new Error("Invalid stored usage identity");
  return result;
}

export async function listUsageEntries(ctx: ProjectContext, runId: string): Promise<readonly UsageEntry[]> {
  if (!validateRunId(runId)) throw new Error("Invalid run");
  return repository(ctx).run((tx) => tx.query(sql.listUsageEntriesByRun, runId));
}
