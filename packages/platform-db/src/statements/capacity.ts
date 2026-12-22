import {
  type QuotaState,
  type QuotaWindow,
  type UsageEntry,
  validateId,
  validateInstant,
  validateQuotaState,
  validateUsageEntry,
} from "@acharapakha/factory-contracts";
import { counter } from "./core.ts";
import { declare } from "./declare.ts";

export interface StoredPool {
  poolId: string;
  hostId: string;
  profileId: string;
  provider: string;
  providerAccountRef: string;
  totalSlots: number;
}

export interface StoredReservation {
  reservationId: string;
  requestId: string;
  requestDigest: string;
  poolId: string;
  hostId: string;
  profileId: string;
  runId: string;
  assignmentId: string;
  generation: number;
  attemptId: string;
  state: number;
}

export interface StoredQuotaAccount {
  provider: string;
  providerAccountRef: string;
  revision: number;
  observedAt: string;
  freshness: QuotaState["freshness"];
  measurementQuality: QuotaState["measurementQuality"];
  availability: QuotaState["availability"];
  reservation: QuotaState["reservation"];
  evidenceRef: string;
  observationDigest: string;
}

function asInstant(value: unknown): string {
  const iso = value instanceof Date ? value.toISOString() : value;
  if (!validateInstant(iso)) throw new Error("Invalid instant");
  return iso;
}

function decodePool(row: Readonly<Record<string, unknown>>): StoredPool {
  const {
    pool_id: poolId,
    host_id: hostId,
    profile_id: profileId,
    provider,
    provider_account_ref: providerAccountRef,
    total_slots: totalSlots,
  } = row;
  if (
    !validateId(poolId) ||
    !validateId(hostId) ||
    !validateId(profileId) ||
    !validateId(provider) ||
    !validateId(providerAccountRef) ||
    typeof totalSlots !== "number" ||
    !Number.isSafeInteger(totalSlots) ||
    totalSlots < 1
  )
    throw new Error("Invalid capacity pool");
  return { poolId, hostId, profileId, provider, providerAccountRef, totalSlots };
}

function decodeReservation(row: Readonly<Record<string, unknown>>): StoredReservation {
  const {
    reservation_id: reservationId,
    request_id: requestId,
    request_digest: requestDigest,
    pool_id: poolId,
    host_id: hostId,
    profile_id: profileId,
    run_id: runId,
    assignment_id: assignmentId,
    attempt_id: attemptId,
    state,
  } = row;
  if (
    !validateId(reservationId) ||
    !validateId(requestId) ||
    typeof requestDigest !== "string" ||
    !validateId(poolId) ||
    !validateId(hostId) ||
    !validateId(profileId) ||
    !validateId(runId) ||
    !validateId(assignmentId) ||
    !validateId(attemptId) ||
    typeof state !== "number"
  )
    throw new Error("Invalid capacity reservation");
  return {
    reservationId,
    requestId,
    requestDigest: `sha256:${requestDigest}`,
    poolId,
    hostId,
    profileId,
    runId,
    assignmentId,
    generation: counter(row.generation),
    attemptId,
    state,
  };
}

function decodeQuotaAccount(row: Readonly<Record<string, unknown>>): StoredQuotaAccount {
  const {
    provider,
    provider_account_ref: providerAccountRef,
    freshness,
    measurement_quality: measurementQuality,
    availability,
    reservation,
    evidence_ref: evidenceRef,
    observation_digest: observationDigest,
  } = row;
  if (
    typeof provider !== "string" ||
    !validateId(providerAccountRef) ||
    typeof observationDigest !== "string" ||
    !validateId(evidenceRef) ||
    (freshness !== "fresh" && freshness !== "stale" && freshness !== "unknown") ||
    (measurementQuality !== "measured" && measurementQuality !== "reported" && measurementQuality !== "estimated") ||
    (availability !== "available" &&
      availability !== "limited" &&
      availability !== "unavailable" &&
      availability !== "unknown") ||
    (reservation !== "exact" && reservation !== "concurrency_only" && reservation !== "none")
  )
    throw new Error("Invalid quota account");
  return {
    provider,
    providerAccountRef,
    revision: counter(row.revision),
    observedAt: asInstant(row.observed_at),
    freshness,
    measurementQuality,
    availability,
    reservation,
    evidenceRef,
    observationDigest: `sha256:${observationDigest}`,
  };
}

function decodeWindow(row: Readonly<Record<string, unknown>>): QuotaWindow {
  const { window_kind: kind, unit, remaining, resets_at: resetsAt, limit_reached: limitReached } = row;
  if (
    typeof kind !== "string" ||
    (unit !== "percent" && unit !== "tokens" && unit !== "requests" && unit !== "unknown") ||
    typeof limitReached !== "boolean"
  )
    throw new Error("Invalid quota window");
  const out: QuotaWindow = { kind, unit, limitReached };
  if (remaining !== null && remaining !== undefined) {
    if (typeof remaining !== "number" || !Number.isFinite(remaining) || remaining < 0)
      throw new Error("Invalid quota window remaining");
    out.remaining = remaining;
  }
  if (resetsAt !== null && resetsAt !== undefined) {
    out.resetsAt = asInstant(resetsAt);
  }
  return out;
}

function decodeUsageEntry(row: Readonly<Record<string, unknown>>): UsageEntry {
  const candidate: Record<string, unknown> = {
    usageId: row.usage_id,
    projectId: row.project_id,
    itemId: row.item_id,
    runId: row.run_id,
    providerAccountRef: row.provider_account_ref,
    observationRef: row.observation_ref,
    quantity: counter(row.quantity),
    unit: row.unit,
    measurementQuality: row.measurement_quality,
  };
  if (row.attempt_id !== null && row.attempt_id !== undefined) candidate.attemptId = row.attempt_id;
  if (row.cost !== null && row.cost !== undefined) candidate.cost = row.cost;
  if (row.correction_of !== null && row.correction_of !== undefined) candidate.correctionOf = row.correction_of;
  if (!validateUsageEntry(candidate)) throw new Error("Invalid usage entry");
  return candidate;
}

export const upsertPool = declare<[string, string, string, string, string, string, number, string], void>(
  "callback",
  `insert into public.capacity_pools values ($1,$2,$3,$4,$5,$6,$7,$8)
 on conflict (project_id,pool_id) do update set total_slots=excluded.total_slots,provider_account_ref=excluded.provider_account_ref,updated_at=excluded.updated_at`,
  () => {},
);

export const readPoolsForProfile = declare<[string, string | null], StoredPool>(
  "callback",
  `select pool_id,host_id,profile_id,provider,provider_account_ref,total_slots
 from public.capacity_pools where profile_id=$1 and ($2::varchar is null or host_id=$2) order by pool_id`,
  decodePool,
);

export const lockPoolsForProfile = declare<[string, string | null], StoredPool>(
  "callback",
  `select pool_id,host_id,profile_id,provider,provider_account_ref,total_slots
 from public.capacity_pools where profile_id=$1 and ($2::varchar is null or host_id=$2) order by pool_id for update`,
  decodePool,
);

export const readRunHost = declare<[string], string>(
  "callback",
  "select host_id from public.capacity_reservations where run_id=$1 order by granted_at asc, reservation_id asc limit 1",
  (row) => {
    if (!validateId(row.host_id)) throw new Error("Invalid host");
    return row.host_id;
  },
);

export const readReservationByRequest = declare<[string], StoredReservation>(
  "callback",
  `select reservation_id,request_id,encode(request_digest,'hex') as request_digest,pool_id,host_id,profile_id,
 run_id,assignment_id,generation,attempt_id,state
 from public.capacity_reservations where request_id=$1`,
  decodeReservation,
);

export const lockReservationByRequest = declare<[string], StoredReservation>(
  "callback",
  `select reservation_id,request_id,encode(request_digest,'hex') as request_digest,pool_id,host_id,profile_id,
 run_id,assignment_id,generation,attempt_id,state
 from public.capacity_reservations where request_id=$1 for update`,
  decodeReservation,
);

export const countActiveReservations = declare<[string], number>(
  "callback",
  "select count(*)::bigint as active from public.capacity_reservations where pool_id=$1 and state=1",
  (row) => counter(row.active),
);

export const insertReservation = declare<
  [string, string, string, Buffer, string, string, string, string, string, number, string, number, null, string, null],
  boolean
>(
  "callback",
  "insert into public.capacity_reservations values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) on conflict (project_id,request_id) do nothing returning true",
  () => true,
);

export const releaseReservationRow = declare<[string, string | null, string, number], boolean>(
  "callback",
  "update public.capacity_reservations set state=2,release_reason=$2,released_at=$3 where reservation_id=$1 and state=1 and generation<=$4 returning true",
  () => true,
);

export const lockQuotaAccountForUpdate = declare<[string, string], StoredQuotaAccount>(
  "callback",
  `select provider,provider_account_ref,revision,observed_at,freshness,measurement_quality,availability,
 reservation,evidence_ref,encode(observation_digest,'hex') as observation_digest
 from public.quota_accounts where provider=$1 and provider_account_ref=$2 for update`,
  decodeQuotaAccount,
);

export const lockQuotaAccountForShare = declare<[string, string], StoredQuotaAccount>(
  "callback",
  `select provider,provider_account_ref,revision,observed_at,freshness,measurement_quality,availability,
 reservation,evidence_ref,encode(observation_digest,'hex') as observation_digest
 from public.quota_accounts where provider=$1 and provider_account_ref=$2 for share`,
  decodeQuotaAccount,
);

export const readQuotaAccountRow = declare<[string, string], StoredQuotaAccount>(
  "callback",
  `select provider,provider_account_ref,revision,observed_at,freshness,measurement_quality,availability,
 reservation,evidence_ref,encode(observation_digest,'hex') as observation_digest
 from public.quota_accounts where provider=$1 and provider_account_ref=$2`,
  decodeQuotaAccount,
);

export const upsertQuotaAccount = declare<
  [string, string, string, number, string, string, string, string, string, string, string, Buffer],
  void
>(
  "callback",
  `insert into public.quota_accounts values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
 on conflict (project_id,provider,provider_account_ref) do update
 set revision=excluded.revision,observed_at=excluded.observed_at,origin=excluded.origin,freshness=excluded.freshness,
 measurement_quality=excluded.measurement_quality,availability=excluded.availability,reservation=excluded.reservation,
 evidence_ref=excluded.evidence_ref,observation_digest=excluded.observation_digest`,
  () => {},
);

export const upsertUsageWindow = declare<
  [string, string, string, string, number, string, string | null, string | null, boolean],
  void
>(
  "callback",
  `insert into public.usage_windows values ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9)
 on conflict (project_id,provider,provider_account_ref,window_kind) do update
 set revision=excluded.revision,unit=excluded.unit,remaining=excluded.remaining,resets_at=excluded.resets_at,
 limit_reached=excluded.limit_reached`,
  () => {},
);

export const readUsageWindows = declare<[string, string, number], QuotaWindow>(
  "callback",
  `select window_kind,unit,remaining,resets_at,limit_reached
 from public.usage_windows where provider=$1 and provider_account_ref=$2 and revision=$3 order by window_kind`,
  decodeWindow,
);

export const lockUsageEntryForUpdate = declare<[string], UsageEntry>(
  "callback",
  `select project_id,usage_id,item_id,run_id,attempt_id,provider_account_ref,observation_ref,quantity,unit,cost,
 measurement_quality,correction_of
 from public.usage_records where usage_id=$1 for update`,
  decodeUsageEntry,
);

export const readUsageEntry = declare<[string], UsageEntry>(
  "callback",
  `select project_id,usage_id,item_id,run_id,attempt_id,provider_account_ref,observation_ref,quantity,unit,cost,
 measurement_quality,correction_of
 from public.usage_records where usage_id=$1`,
  decodeUsageEntry,
);

export const insertUsageEntry = declare<
  [
    string,
    string,
    string,
    string,
    string | null,
    string,
    string,
    number,
    string,
    string | null,
    string,
    string | null,
    string,
  ],
  boolean
>(
  "callback",
  "insert into public.usage_records values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$12,$13) on conflict (project_id,usage_id) do nothing returning true",
  () => true,
);

export const listUsageEntriesByRun = declare<[string], UsageEntry>(
  "callback",
  `select project_id,usage_id,item_id,run_id,attempt_id,provider_account_ref,observation_ref,quantity,unit,cost,
 measurement_quality,correction_of
 from public.usage_records where run_id=$1 order by recorded_at asc, usage_id asc`,
  decodeUsageEntry,
);

export function buildQuotaState(account: StoredQuotaAccount, windows: readonly QuotaWindow[]): QuotaState {
  const state: QuotaState = {
    schemaVersion: 1,
    provider: account.provider,
    providerAccountRef: account.providerAccountRef,
    revision: account.revision,
    windows: [...windows],
    observedAt: account.observedAt,
    freshness: account.freshness,
    measurementQuality: account.measurementQuality,
    availability: account.availability,
    reservation: account.reservation,
    evidenceRef: account.evidenceRef,
  };
  if (!validateQuotaState(state)) throw new Error("Invalid quota state");
  return state;
}
