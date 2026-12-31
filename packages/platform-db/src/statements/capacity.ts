import { type RunId, validateId, validateRunId } from "@acharapakha/factory-contracts";
import { counter } from "./core.ts";
import { declare } from "./declare.ts";
import { retained } from "./work.ts";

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

/** Older installations can have pools without one named main. */
export const installedPool = declare<[], ReturnType<typeof pool>>(
  "callback",
  "select * from public.capacity_pools order by (pool_id='main') desc, total_slots desc limit 1",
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
   where run_id=$1 and reservation_id is not null order by generation desc, released_at desc nulls first limit 1`,
  ({ host_id: hostId, generation, attempt_id: attemptId, held }) => {
    if (!validateId(hostId) || !validateId(attemptId) || typeof held !== "boolean")
      throw new Error("Invalid previous grant");
    return { hostId, generation: counter(generation), attemptId, held };
  },
);

const poolRoom = `p.total_slots > (select count(*) from public.capacity_reservations r
  where r.pool_id=p.pool_id and r.reservation_id is not null and r.released_at is null)`;

export const available = declare<[string, string | null], ReturnType<typeof pool>>(
  "callback",
  `select p.* from public.capacity_pools p
   where p.profile_id=$1 and ($2::text is null or p.host_id=$2)
     and ${poolRoom}
   order by p.pool_id limit 1`,
  pool,
);

/**
 * A run may store its end before the host is clean. A terminal item with outstanding work keeps
 * the slot even then. Before assembly, the runtime selection links the run to its item.
 */
const ended = (slot: "r" | "c") => `(
  coalesce((select case
      when i.route->-1->>'traversalId'<>s.traversal_id then true
      when i.item_id in (${retained}) then false
      when i.status in ('delivered','failed','closed','cancelled') then true end
    from public.activity_results a
    join public.stage_runtime_pins s on s.stage_runtime_ref=a.result->>'stageRuntimeRef'
    join public.items_projection i on (i.project_id,i.item_id)=(s.project_id,s.item_id)
    where a.workflow_id='run/'||${slot}.run_id and a.operation='releases.resolveRuntime.v1'
      and s.project_id=${slot}.project_id
    order by a.effect_seq desc limit 1), f.run_state->>'tag' in ('completed','failed','superseded','cancelled'),false))`;

// Before the first assembly only the resolution links the run to its stage. Later grants must
// also match the assignment and profile already used by this attempt.
export const admissionRuntime = declare<[string, string, string], string>(
  "callback",
  `select s.runtime->>'runtimeManifestRef' as manifest
   from public.activity_results a
   join public.stage_runtime_pins s on s.stage_runtime_ref=a.result->>'stageRuntimeRef'
   join public.items_projection i on (i.project_id,i.item_id)=(s.project_id,s.item_id)
   left join public.runs r on r.project_id=s.project_id and r.run_id=$1
   where a.workflow_id='run/'||$1 and a.operation='releases.resolveRuntime.v1'
     and a.result->>'selectionRevision'=s.runtime->>'selectionRevision'
     and a.result->>'runtimeManifestRef'=s.runtime->>'runtimeManifestRef'
     and i.status in ('running','paused') and i.route->-1->>'traversalId'=s.traversal_id
     and i.manifest_id=s.runtime->>'itemManifestRef'
     and (r.run_id is null or (r.item_id,r.traversal_id,r.assignment_id)=(s.item_id,s.traversal_id,$2))
     and not exists (select from public.session_assemblies where run_id=$1 and assembly->>'profileId'<>$3)
   order by a.effect_seq desc limit 1`,
  ({ manifest }) => {
    if (!validateId(manifest)) throw new Error("Invalid stage release");
    return manifest;
  },
);

// A release between turns frees the profile and account, but the run can still own a sandbox.
// Look up the last grant only for runs that can still use it. Pending polls never own a place.
// A stop, a revocation and every end advance the fence without a new attempt, and the sandbox goes with them. A run that
// failed stores no final state, and one that is resumed waits for a place like any other.
export const residents = declare<[], RunId>(
  "callback",
  `select r.run_id from public.run_fences f
   cross join lateral (
     select project_id,run_id,generation,release_reason from public.capacity_reservations
     where run_id=f.run_id and reservation_id is not null
     order by generation desc,released_at desc nulls first limit 1
   ) r
   where f.run_state->>'tag' not in ('stopped','completed','failed','superseded','cancelled')
     and r.release_reason in ('wait','limit','turn_abandoned') and not ${ended("r")}
     and f.generation-r.generation=(select count(*) from public.attempts a
                                    where a.run_id=f.run_id and a.generation>r.generation)
   order by r.run_id`,
  ({ run_id }) => {
    if (!validateRunId(run_id)) throw new Error("Invalid resident run");
    return run_id;
  },
);

/** The slots that other projects hold on this host. Until the transaction ends, no other project is granted one. */
export const agentsOfOthers = declare<[string], number>(
  "callback",
  "select public.agents_of_others($1) as agents",
  ({ agents }) => counter(agents),
);

/** Whether an earlier run of the same item had a session. Before its first one, only the resolution names a run's item. */
export const continuesItem = declare<[string], boolean>(
  "callback",
  `select from public.activity_results a
   join public.stage_runtime_pins s on s.stage_runtime_ref=a.result->>'stageRuntimeRef'
   join public.runs r on (r.project_id,r.item_id)=(s.project_id,s.item_id) and r.run_id<>$1
   where a.workflow_id='run/'||$1 and a.operation='releases.resolveRuntime.v1' limit 1`,
  () => true,
);

/** All executing runs, with the ones competing for this pool or trial account marked. */
export const holders = declare<
  [string, string | null, string | null, string | null],
  { requestId: string; runId: RunId; ended: boolean; competing: boolean }
>(
  "callback",
  `select r.request_id,r.run_id,${ended("r")} as ended,
     case when $3::text is null then p.profile_id=$1 and ($2::text is null or p.host_id=$2)
          else p.provider=$3 and p.provider_account_ref=$4 end as competing
   from public.capacity_reservations r join public.capacity_pools p using(project_id,pool_id)
   left join public.run_fences f using(project_id,run_id)
   where r.reservation_id is not null and r.released_at is null order by r.request_id`,
  ({ request_id: requestId, run_id: runId, ended, competing }) => {
    if (!validateId(requestId) || !validateRunId(runId) || typeof ended !== "boolean" || typeof competing !== "boolean")
      throw new Error("Invalid slot holder");
    return { requestId, runId, ended, competing };
  },
);

// A stop advances the fence without creating another attempt.
export const lastAttempt = declare<[string], { generation: number; attemptId: string }>(
  "callback",
  "select generation,attempt_id from public.attempts where run_id=$1 order by generation desc limit 1",
  ({ generation, attempt_id: attemptId }) => {
    if (!validateId(attemptId)) throw new Error("Invalid attempt");
    return { generation: counter(generation), attemptId };
  },
);

// Keep the pool a poll needs separate from a grant. Only an unambiguous binding can claim priority.
export const waitPool = declare<[string, string, string | null], void>(
  "callback",
  `update public.capacity_reservations set pool_id=(
     select min(pool_id) from public.capacity_pools
     where profile_id=$2 and ($3::text is null or host_id=$3) having count(*)=1)
   where request_id=$1 and reservation_id is null and released_at is null`,
  () => {},
);

/** The items of these runs. Before assembly only the resolution names one. */
export const itemsOfRuns = declare<[readonly string[]], { runId: string; itemId: string }>(
  "callback",
  `select u.run_id,coalesce(r.item_id,s.item_id) as item_id from unnest($1::varchar[]) u(run_id)
   left join public.runs r using(run_id)
   left join lateral (
     select p.item_id from public.activity_results a
     join public.stage_runtime_pins p on p.stage_runtime_ref=a.result->>'stageRuntimeRef'
     where a.workflow_id='run/'||u.run_id and a.operation='releases.resolveRuntime.v1'
     order by a.effect_seq desc limit 1
   ) s on r.item_id is null
   where coalesce(r.item_id,s.item_id) is not null`,
  ({ run_id: runId, item_id: itemId }) => {
    if (!validateId(runId) || !validateId(itemId)) throw new Error("Invalid item of a run");
    return { runId, itemId };
  },
);

/**
 * The slots that the present attempts of runs asked for and didn't give up. A run is linked to its item
 * only once its first session is assembled, after it has a slot. But before it asks for one it selects the runtime of
 * its item's stage, and that answer is stored under the run's workflow and names the item's own pin. The app may not read
 * the project of an answer. Row security keeps to the present one.
 */
const requested = `from public.capacity_reservations c
   join public.run_fences f using(project_id,run_id)
   join public.activity_results a on a.workflow_id='run/'||c.run_id and a.operation='releases.resolveRuntime.v1'
   join public.stage_runtime_pins s on s.project_id=c.project_id and s.stage_runtime_ref=a.result->>'stageRuntimeRef'
   where (c.attempt_id,c.generation)=(f.attempt_id,f.generation)
     and c.released_at is null
     and f.run_state->>'tag' not in ('completed','failed','superseded','cancelled')`;
/** Those that weren't granted yet. */
const waiting = `${requested} and c.reservation_id is null`;

export const waitingForSlot = declare<[readonly string[]], string>(
  "callback",
  `select distinct s.item_id ${waiting} and s.item_id=any($1)`,
  ({ item_id: itemId }) => {
    if (!validateId(itemId)) throw new Error("Invalid stored wait");
    return itemId;
  },
);

/** Those of the items with a run that was granted a slot. It counts before the run itself is linked to its item. */
export const holdingSlot = declare<[readonly string[]], string>(
  "callback",
  `select distinct s.item_id ${requested} and c.reservation_id is not null and not ${ended("c")} and s.item_id=any($1)`,
  ({ item_id: itemId }) => {
    if (!validateId(itemId)) throw new Error("Invalid stored grant");
    return itemId;
  },
);

// The items in $1 already have a place, so any other one is waiting for its first.
// A trial uses the whole account, even across profiles.
export const waitingAccounts = declare<
  [readonly string[]],
  { provider: string; providerAccountRef: string; busy: boolean }
>(
  "callback",
  `select distinct p.provider,p.provider_account_ref,exists(
     select from public.capacity_reservations r join public.capacity_pools h using(project_id,pool_id)
     where r.reservation_id is not null and r.released_at is null
       and (h.provider,h.provider_account_ref)=(p.provider,p.provider_account_ref)) as account_busy
   from public.capacity_pools p
   where ${poolRoom} and p.pool_id in (select c.pool_id ${waiting}
       and not f.terminal and f.run_state->>'tag' not in ('stopping','stopped')
       and s.item_id<>all($1::varchar[]) and a.result->>'selectionRevision'=s.runtime->>'selectionRevision'
       and a.result->>'runtimeManifestRef'=s.runtime->>'runtimeManifestRef'
       and exists(select from public.items_projection i where i.item_id=s.item_id
         and i.status in ('running','paused') and i.route->-1->>'traversalId'=s.traversal_id
         and i.manifest_id=s.runtime->>'itemManifestRef'))`,
  ({ provider, provider_account_ref: providerAccountRef, account_busy: busy }) => {
    if (!validateId(provider) || !validateId(providerAccountRef) || typeof busy !== "boolean")
      throw new Error("Invalid waiting account");
    return { provider, providerAccountRef, busy };
  },
);

/**
 * For how many seconds the item's runs have held a slot. A run that was killed never gives its slot back itself, so
 * once it has ended or its slot was taken from it, its last fact is the end. That can be too early, because the end of a
 * lost run is known to nobody. The times are the worker's, and a run counts only once its first session is
 * assembled.
 */
export const agentSeconds = declare<[string], number>(
  "callback",
  `select coalesce(sum(greatest(0,extract(epoch from
     case when c.released_at is not null and c.release_reason is distinct from 'run_ended' then c.released_at
          when c.released_at is not null or f.run_state->>'tag' in ('completed','failed','superseded','cancelled') or ${ended("c")}
          then public.last_recorded_at('run',c.run_id)
          else statement_timestamp() end - c.granted_at))),0)::bigint as seconds
   from public.capacity_reservations c join public.runs r using(project_id,run_id)
   join public.run_fences f using(project_id,run_id)
   where r.item_id=$1 and c.granted_at is not null`,
  ({ seconds }) => counter(seconds),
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

export const releaseLostRun = declare<[string], void>(
  "callback",
  `update public.capacity_reservations set released_at=clock_timestamp(),release_reason='run_ended'
   where run_id=$1 and released_at is null`,
  () => {},
);
