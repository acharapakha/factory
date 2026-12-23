import { type RunId, validateId, validateRunId } from "@acharapakha/factory-contracts";
import { counter } from "./core.ts";
import { declare } from "./declare.ts";

function pool(row: Readonly<Record<string, unknown>>) {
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

export const savePool = declare<
  [string, string, string, string, string, string, number, string],
  ReturnType<typeof pool>
>(
  "callback",
  `insert into public.capacity_pools as p values ($1,$2,$3,$4,$5,$6,$7,$8)
   on conflict (project_id,pool_id) do update set total_slots=excluded.total_slots,updated_at=excluded.updated_at
   where (p.host_id,p.profile_id,p.provider,p.provider_account_ref)=
         (excluded.host_id,excluded.profile_id,excluded.provider,excluded.provider_account_ref)
   returning *`,
  pool,
);

export const pools = declare<[string, string | null], ReturnType<typeof pool>>(
  "callback",
  "select * from public.capacity_pools where profile_id=$1 and ($2::text is null or host_id=$2) order by pool_id",
  pool,
);

interface Reservation {
  runId: string;
  attemptId: string;
  generation: number;
  digest: string | null;
  reservationId: string | null;
  hostId: string | null;
  released: boolean;
}

export const reservation = declare<[string], Reservation>(
  "callback",
  `select run_id,attempt_id,generation,encode(request_digest,'hex') as digest,reservation_id,host_id,
          released_at is not null as released
   from public.capacity_reservations left join public.capacity_pools using(project_id,pool_id) where request_id=$1`,
  ({
    run_id: runId,
    attempt_id: attemptId,
    generation,
    digest,
    reservation_id: reservationId,
    host_id: hostId,
    released,
  }) => {
    if (
      !validateId(runId) ||
      !validateId(attemptId) ||
      (digest !== null && typeof digest !== "string") ||
      (reservationId !== null && !validateId(reservationId)) ||
      (hostId !== null && !validateId(hostId)) ||
      typeof released !== "boolean"
    )
      throw new Error("Invalid reservation");
    return { runId, attemptId, generation: counter(generation), digest, reservationId, hostId, released };
  },
);

export const remember = declare<[string, string, string, string, number, string | null], void>(
  "callback",
  `insert into public.capacity_reservations(project_id,request_id,run_id,attempt_id,generation,request_digest)
   values ($1,$2,$3,$4,$5,decode($6,'hex'))
   on conflict (project_id,request_id) do update set request_digest=excluded.request_digest
   where capacity_reservations.request_digest is null`,
  () => {},
);

// Only granted requests establish affinity. The run keeps its host between grants.
export const lastGrant = declare<[string], { hostId: string; generation: number; attemptId: string; held: boolean }>(
  "callback",
  `select host_id,generation,attempt_id,released_at is null as held
   from public.capacity_reservations join public.capacity_pools using(project_id,pool_id)
   where run_id=$1 order by generation desc, released_at desc nulls first limit 1`,
  ({ host_id: hostId, generation, attempt_id: attemptId, held }) => {
    if (!validateId(hostId) || !validateId(attemptId) || typeof held !== "boolean")
      throw new Error("Invalid previous grant");
    return { hostId, generation: counter(generation), attemptId, held };
  },
);

export const available = declare<[string, string | null], ReturnType<typeof pool>>(
  "callback",
  `select p.* from public.capacity_pools p
   where p.profile_id=$1 and ($2::text is null or p.host_id=$2)
     and p.total_slots > (select count(*) from public.capacity_reservations r
                          where r.pool_id=p.pool_id and r.released_at is null)
   order by p.pool_id limit 1`,
  pool,
);

/** Who holds the slots of a profile, and whether the stored state of that run is final. */
export const holders = declare<[string, string | null], { requestId: string; runId: RunId; ended: boolean }>(
  "callback",
  `select r.request_id,r.run_id,
          coalesce(f.run_state->>'tag' in ('completed','failed','superseded','cancelled'),false) as ended
   from public.capacity_reservations r join public.capacity_pools p using(project_id,pool_id)
   left join public.run_fences f using(project_id,run_id)
   where p.profile_id=$1 and ($2::text is null or p.host_id=$2) and r.released_at is null
   order by r.request_id`,
  ({ request_id: requestId, run_id: runId, ended }) => {
    if (!validateId(requestId) || !validateRunId(runId) || typeof ended !== "boolean")
      throw new Error("Invalid slot holder");
    return { requestId, runId, ended };
  },
);

/**
 * Whether the present attempt of a run asked for a slot, was given none and still wants one. A run is linked to its item
 * only once its first session is assembled, after it has a slot. A project has one open item, so an unfinished run
 * without an item counts for that one. Ask for an open item only.
 */
export const waitsForSlot = declare<[string], boolean>(
  "callback",
  `select 1 from public.capacity_reservations c
   join public.run_fences f using(project_id,run_id)
   left join public.runs r using(project_id,run_id)
   where (r.item_id=$1 or r.item_id is null) and (c.attempt_id,c.generation)=(f.attempt_id,f.generation)
     and c.reservation_id is null and c.released_at is null
     and f.run_state->>'tag' not in ('completed','failed','superseded','cancelled') limit 1`,
  () => true,
);

export const grantSlot = declare<[string, string, string, string], boolean>(
  "callback",
  `update public.capacity_reservations set reservation_id=$2,pool_id=$3,granted_at=$4
   where request_id=$1 and released_at is null and reservation_id is null
   and not exists (select from public.capacity_reservations where reservation_id=$2) returning true`,
  () => true,
);

export const release = declare<[string, string, string | null], void>(
  "callback",
  "update public.capacity_reservations set released_at=$2, release_reason=$3 where request_id=$1",
  () => {},
);
