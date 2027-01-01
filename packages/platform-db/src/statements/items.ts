import {
  type AssignmentId,
  type Cohort,
  type ItemId,
  type ItemLink,
  type ItemState,
  type RoundFailure,
  type RoundHistory,
  type RunId,
  type TransitionRecordRequest,
  type UntrustedReproduction,
  validateAssignmentId,
  validateCohort,
  validateId,
  validateInstant,
  validateItemId,
  validateItemLink,
  validateItemState,
  validateRoundFailure,
  validateRoundHistory,
  validateRunId,
  validateUntrustedReproduction,
} from "@acharapakha/factory-contracts";
import { counter } from "./core.ts";
import { declare } from "./declare.ts";
import { MAY_HAVE_APPLIED } from "./effects.ts";
import { queuedMerges, shipments } from "./work.ts";

export interface Traversal {
  stageId: string;
  traversalId: string;
  /** Which traversal of the item this is, counted from 1. Absent for one that was recorded without it. */
  traversalSeq?: number;
  /** Pinned for the writer even after the route has dropped the preceding pass. */
  round?: { traversalId: string; baseRevision: string; headRevision?: string; reason: string };
  roundHistory?: RoundHistory;
  roundFailure?: RoundFailure;
  roundRetry?: NonNullable<TransitionRecordRequest["roundRetry"]>;
}
export interface Item {
  status: ItemState;
  takenOverAt?: string;
  takeoverAgent?: string;
  takeoverActorId?: string;
  takeoverResolution?: string;
  takeoverResolvedAt?: string;
  depth: number;
  workType: string | null;
  cohort: Cohort;
  manifestId: string | null;
  revision: number;
  factRef: string;
  route: Traversal[];
  edges: { edgeId: string; count: number; cap: number | null; revision: number }[];
  links: ItemLink[];
  /** Why the item ended, as a code. */
  endReason: string | null;
  ciWaitUntil: string | null;
}
export function traversal(v: unknown): v is Traversal {
  return (
    !!v &&
    typeof v === "object" &&
    "stageId" in v &&
    validateId(v.stageId) &&
    "traversalId" in v &&
    validateId(v.traversalId) &&
    (!("round" in v) ||
      (!!v.round &&
        typeof v.round === "object" &&
        "traversalId" in v.round &&
        validateId(v.round.traversalId) &&
        "reason" in v.round &&
        validateId(v.round.reason) &&
        "baseRevision" in v.round &&
        validateId(v.round.baseRevision) &&
        (!("headRevision" in v.round) || validateId(v.round.headRevision)))) &&
    (!("roundHistory" in v) || validateRoundHistory(v.roundHistory)) &&
    (!("roundFailure" in v) || validateRoundFailure(v.roundFailure)) &&
    (!("roundRetry" in v) ||
      (!!v.roundRetry &&
        typeof v.roundRetry === "object" &&
        "at" in v.roundRetry &&
        validateInstant(v.roundRetry.at) &&
        "reason" in v.roundRetry &&
        validateId(v.roundRetry.reason))) &&
    (!("traversalSeq" in v) || Number.isSafeInteger(v.traversalSeq))
  );
}
/** When the facts were stored that items name as their last moves. Null when the feed has no such fact. */
export const factTimes = declare<[readonly string[]], { factRef: string; at: Date | null }>(
  "callback",
  "select ref,public.fact_recorded_at(ref) as recorded_at from unnest($1::varchar[]) ref",
  ({ ref: factRef, recorded_at: at }) => {
    if (!validateId(factRef) || (at !== null && !(at instanceof Date))) throw new Error("Invalid stored time");
    return { factRef, at };
  },
);
const itemColumns = `status,depth,work_type,cohort,manifest_id,route,revision,fact_ref,end_reason,ci_wait_until,item_id,
 (select t.taken_at from public.item_takeovers t where (t.project_id,t.item_id)=(i.project_id,i.item_id)) taken_at,
 (select c.receipt->'actor'->>'via' from public.item_takeovers t join public.command_receipts c on c.command_key=t.command_key
  where (t.project_id,t.item_id)=(i.project_id,i.item_id)) takeover_agent,
 (select c.receipt->'actor'->>'actorId' from public.item_takeovers t join public.command_receipts c on c.command_key=t.command_key
  where (t.project_id,t.item_id)=(i.project_id,i.item_id)) takeover_actor_id,
 (select t.resolved_at from public.takeover_resolutions t where (t.project_id,t.item_id)=(i.project_id,i.item_id)) takeover_resolved_at,
 (select t.resolution from public.takeover_resolutions t where (t.project_id,t.item_id)=(i.project_id,i.item_id)) takeover_resolution,
 array(select jsonb_build_object('edgeId',edge_id,'count',taken,'cap',cap,'revision',e.revision)
 from public.edge_counter_projection e where e.project_id=i.project_id and e.item_id=i.item_id order by edge_id) edges,
 array(select jsonb_build_object('projectId',project_id,'sourceItemId',from_item,'targetItemId',to_item,'kind',kind,'evidenceRef',cause)
 from public.item_links l where l.project_id=i.project_id and l.to_item=i.item_id order by from_item,kind) links`;
// The receipt is visible through its tenant policy. The app can read its command key and receipt columns.
const anItem = `select ${itemColumns} from public.items_projection i where`;
function decodeItem(row: Readonly<Record<string, unknown>>): Item {
  const {
    status,
    depth,
    work_type: workType,
    cohort,
    manifest_id: manifestId,
    route,
    edges,
    links,
    fact_ref: factRef,
    end_reason: endReason,
    ci_wait_until: ciWaitUntil,
  } = row;
  if (
    (row.taken_at != null && !(row.taken_at instanceof Date)) ||
    !validateItemState(status) ||
    typeof depth !== "number" ||
    !validateCohort(cohort) ||
    !validateId(factRef) ||
    (workType !== null && !validateId(workType)) ||
    (manifestId !== null && !validateId(manifestId)) ||
    (endReason !== null && !validateId(endReason)) ||
    (ciWaitUntil !== null && !(ciWaitUntil instanceof Date)) ||
    !Array.isArray(route) ||
    !route.every(traversal) ||
    !Array.isArray(edges) ||
    !edges.every(
      (e) =>
        validateId(e.edgeId) &&
        Number.isSafeInteger(e.count) &&
        Number.isSafeInteger(e.revision) &&
        (e.cap === null || Number.isSafeInteger(e.cap)),
    ) ||
    !Array.isArray(links) ||
    !links.every(validateItemLink)
  )
    throw new Error("Invalid item");
  return {
    status,
    depth,
    workType,
    cohort,
    manifestId,
    route,
    ...(row.taken_at && { takenOverAt: row.taken_at.toISOString() }),
    ...(validateId(row.takeover_actor_id) && { takeoverActorId: row.takeover_actor_id }),
    ...(typeof row.takeover_agent === "string" &&
      /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/.test(row.takeover_agent) && {
        takeoverAgent: row.takeover_agent,
      }),
    ...(typeof row.takeover_resolution === "string" && { takeoverResolution: row.takeover_resolution }),
    ...(row.takeover_resolved_at instanceof Date && { takeoverResolvedAt: row.takeover_resolved_at.toISOString() }),
    revision: counter(row.revision),
    factRef,
    edges,
    links,
    endReason,
    ciWaitUntil: ciWaitUntil?.toISOString() ?? null,
  };
}
export const item = declare<[string], Item>("callback", `${anItem} item_id=$1`, decodeItem);
export const itemsOf = declare<[readonly string[]], { itemId: string; item: Item; lastRunChangeAt: Date | null }>(
  "callback",
  `select ${itemColumns},
   (select max(public.last_recorded_at('run',r.run_id)) from public.runs r
    where (r.project_id,r.item_id)=(i.project_id,i.item_id)) as last_run_change_at
   from public.items_projection i where item_id=any($1)`,
  (row) => {
    const { item_id: itemId, last_run_change_at: lastRunChangeAt } = row;
    if (!validateId(itemId) || (lastRunChangeAt !== null && !(lastRunChangeAt instanceof Date)))
      throw new Error("Invalid item");
    return { itemId, item: decodeItem(row), lastRunChangeAt };
  },
);
export const saveItem = declare<
  [
    string,
    string,
    string | null,
    string,
    number,
    string,
    string | null,
    string,
    number,
    string,
    string | null,
    string | null,
  ],
  void
>(
  "callback",
  `insert into public.items_projection values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
 on conflict (project_id,item_id) do update set work_type=excluded.work_type,status=excluded.status,
 cohort=excluded.cohort,manifest_id=excluded.manifest_id,route=excluded.route,revision=excluded.revision,fact_ref=excluded.fact_ref,
 end_reason=excluded.end_reason,ci_wait_until=excluded.ci_wait_until`,
  () => {},
);
export interface WaitForEdge {
  waiter: string;
  waitsOn: string;
}
export const waits = declare<[string], WaitForEdge>(
  "callback",
  "select to_item,from_item from public.item_links where project_id=$1 and kind='blocks'",
  ({ to_item: waiter, from_item: waitsOn }) => {
    if (!validateId(waiter) || !validateId(waitsOn)) throw new Error("Invalid stored wait");
    return { waiter, waitsOn };
  },
);
export const link = declare<[string, string, string, string, string], void>(
  "callback",
  "insert into public.item_links values ($1,$2,$3,$4,$5)",
  () => {},
);
export const takeEdge = declare<[string, string, string, number | null, number], number>(
  "callback",
  `insert into public.edge_counter_projection values ($1,$2,$3,1,$4,$5)
 on conflict (project_id,item_id,edge_id) do update set taken=edge_counter_projection.taken+1,cap=excluded.cap,revision=excluded.revision returning taken`,
  (row) => counter(row.taken),
);
export const usedTraversal = declare<[string, string], boolean>(
  "callback",
  `select 1 from public.stage_outputs where item_id=$1 and traversal_id=$2
   union all select 1 from public.stage_turns where item_id=$1 and traversal_id=$2 limit 1`,
  () => true,
);

export type TurnKind = "agent" | "delivery";
export const activeTurns = declare<
  [],
  {
    itemId: string;
    traversalId: string | null;
    status: ItemState;
    revision: number;
    endReason: string | null;
    acceptedReason: string | null;
    needsHost: boolean;
  }
>(
  "callback",
  `select item_id,traversal_id,status,revision,end_reason,kind='agent' and claim_id is not null as needs_host,
     (select o.preconditions->>'reason' from public.outbox o
       where o.project_id=t.project_id and o.kind=1 and o.target_ref=t.item_id and o.state=2 and o.delivery_outcome='applied'
         and o.contract='urn:factory:pipeline:OwnerCommand:1' and o.payload->>'variant'='cancel'
         and o.payload->>'runId' is null and o.payload->>'expectedRevision'=i.revision::text
       order by o.delivered_at desc limit 1) as accepted_reason
   from public.stage_turns t join public.items_projection i using(project_id,item_id)
   where active
   union all select p.item_id,null,p.status,p.revision,null,false,null from public.items_projection p
   where p.status not in ('closed','failed','cancelled')
     and not exists(select from public.stage_turns t where t.item_id=p.item_id and t.active)
   union all select i.item_id,null,'received',0,null,false,null from public.intakes i
   where i.try_number is not null and i.record->>'disposition'<>'dismissed'
     and not exists(select from public.items_projection p where p.item_id=i.item_id)
     and exists(select from public.outbox o where (o.project_id,o.target_ref,o.dedupe_key)=(i.project_id,i.item_id,i.intake_id)
       and o.kind=1 and o.state=2)`,
  ({ item_id: itemId, traversal_id: traversalId, status, revision, end_reason, accepted_reason, needs_host }) => {
    if (!validateId(itemId) || (traversalId !== null && !validateId(traversalId)) || !validateItemState(status))
      throw new Error("Invalid stage turn");
    return {
      itemId,
      traversalId,
      status,
      revision: counter(revision),
      endReason: typeof end_reason === "string" ? end_reason : null,
      needsHost: needs_host === true,
      acceptedReason: typeof accepted_reason === "string" ? accepted_reason : null,
    };
  },
);

/** Open items on a delivery that gave its turn back at the merge. No active turn leads to them any more. */
export const mergedItems = `public.items_projection i join public.stage_turns t using(project_id,item_id)
   where t.kind='delivery' and not t.active and t.traversal_id=i.route->-1->>'traversalId'
     and i.status not in ('closed','failed','cancelled')`;
// Use the same evidence for release as for an update. A voided approval cannot recall a sent request.
export const pendingShipment = declare<[string], string>(
  "callback",
  `select operation_id from (${shipments}) e where item_id=$1`,
  ({ operation_id: id }) => {
    if (!validateId(id)) throw new Error("Invalid operation");
    return id;
  },
);

export const roundShipment = declare<
  [string, string],
  {
    operationId: string;
    operationKey: string;
    traversalId: string;
    stepId: string;
    merged: boolean;
    published: boolean;
    approvalId: string | null;
    dispatchable: boolean;
  }
>(
  "callback",
  `select o.operation_id, o.operation_key, o.proposal->'scope'->>'traversalId' as traversal_id, s.step_id,
     (o.state='complete' and o.proposal->>'effectClass'='merge') as merged,
     (o.state='complete' and o.proposal->>'effectClass'='open_pr') as published,
     o.body->>'approvalId' as approval_id,
     (o.state='in_progress' and s.proposed and o.body->>'queued' is distinct from 'true'
       and not exists (
         select from jsonb_array_elements(coalesce(o.body->'observations', '[]'::jsonb)) proof
         where proof->>'stepId'=s.step_id
           and proof->'result' @> '{"variant":"absent","authoritative":true}'
       )) as dispatchable
   from public.operations o
   join lateral (
     select step_id, (receipt->>'tag'='proposed') as proposed
     from public.steps s where (s.project_id,s.operation_id)=(o.project_id,o.operation_id)
     order by case
       when o.state='complete' and facts->>'action'='merge' then 0
       when receipt->>'tag' in ('dispatching','observed','uncertain','reconciling') then 0
       when receipt->>'tag' = 'needs_owner' then 1
       when receipt->>'tag' <> 'verified' then 2
       else 3 end, ordinal
     limit 1
   ) s on true
   where o.proposal->'scope'->>'itemId'=$1 and (
     (o.proposal->'scope'->>'traversalId'=$2 and o.state='complete' and o.proposal->>'effectClass' in ('merge','open_pr'))
     or o.operation_id in (select operation_id from (${shipments}) e where item_id=$1)
   )
   order by merged desc, published,
     (select a.opened_at from public.approvals a where a.project_id=o.project_id
       and a.approval_id=o.body->>'approvalId' and o.state='complete') desc nulls last,
     o.operation_id limit 1`,
  ({
    operation_id: operationId,
    operation_key: operationKey,
    traversal_id: traversalId,
    step_id: stepId,
    merged,
    published,
    approval_id: approvalId,
    dispatchable,
  }) => {
    if (
      !validateId(operationId) ||
      !validateId(operationKey) ||
      !validateId(traversalId) ||
      !validateId(stepId) ||
      typeof merged !== "boolean" ||
      typeof published !== "boolean" ||
      (approvalId !== null && !validateId(approvalId)) ||
      typeof dispatchable !== "boolean"
    )
      throw new Error("Invalid round shipment");
    return { operationId, operationKey, traversalId, stepId, merged, published, approvalId, dispatchable };
  },
);

// Completed publications no longer hold a turn. Retry cleanup separately from the release checks.
export const endedPublications = declare<[string | null], string>(
  "callback",
  `select o.operation_id from public.operations o
   join public.items_projection i on i.project_id=o.project_id and i.item_id=o.proposal->'scope'->>'itemId'
   where ($1::text is null or o.operation_id=$1) and i.status in ('failed','cancelled')
     and not exists(select from public.item_takeovers where item_id=i.item_id)
     and i.end_reason is distinct from 'cancelled_after_merge'
     and o.state in ('complete','abandoned','superseded_by_route')
     and not exists(select from public.activity_results a where a.workflow_id='publication-cleanup/'||o.operation_id and a.effect_seq=0
       and a.operation='publication-cleanup' and a.result is not null)
     and exists(select from public.steps s where (s.project_id,s.operation_id)=(o.project_id,o.operation_id)
       and s.facts->>'action'='open_pr' and s.receipt->>'tag'='verified')
     and not exists(select from (${shipments}) e where e.item_id=i.item_id)
     and not exists(select from public.operations m join public.steps s using(project_id,operation_id)
       where m.project_id=i.project_id and m.proposal->'scope'->>'itemId'=i.item_id
         and s.facts->>'action'='merge' and ${MAY_HAVE_APPLIED})
   order by o.operation_id`,
  ({ operation_id: id }) => {
    if (!validateId(id)) throw new Error("Invalid operation");
    return id;
  },
);

const waiting = `exists(select from public.delivery_waits w
  where (w.project_id,w.item_id,w.traversal_id)=(t.project_id,t.item_id,t.traversal_id) and w.waiting_at is not null)`;

// A broker write may settle one operation and leave another uncertain. Read both on one snapshot.
export const canWait = declare<[string, string | null], boolean>(
  "callback",
  `select $2::varchar is null or exists(select from public.operations where operation_key=$2
     and proposal->'scope'->>'itemId'=$1 and proposal->>'effectClass'='open_pr' and state='complete') as published,
     exists(select from (${shipments}) s where s.item_id=$1) as pending`,
  ({ published, pending }) => {
    if (typeof published !== "boolean" || typeof pending !== "boolean") throw new Error("Invalid publication");
    return published && !pending;
  },
);
export const beginWait = declare<[string, string], boolean>(
  "callback",
  `with released as (
     update public.stage_turns set claim_id=null,claimed_at=null
     where item_id=$1 and traversal_id=$2 and active and kind='delivery'
     returning project_id,item_id,traversal_id)
   insert into public.delivery_waits as w
   select project_id,item_id,traversal_id,clock_timestamp(),null from released
   on conflict (project_id,item_id,traversal_id) do update
     set waiting_at=coalesce(w.waiting_at,excluded.waiting_at),requested_at=null returning true`,
  () => true,
);
// The start lock orders requests even when two arrive in one database millisecond.
export const requestPlace = declare<[string, string], boolean>(
  "callback",
  `update public.delivery_waits set requested_at=coalesce(requested_at,
     greatest(clock_timestamp(),(select max(requested_at) from public.delivery_waits)+interval '1 millisecond'))
   where item_id=$1 and traversal_id=$2 and waiting_at is not null returning true`,
  () => true,
);
export const endWait = declare<[string, string], boolean>(
  "callback",
  `update public.delivery_waits set waiting_at=null,requested_at=null
   where item_id=$1 and traversal_id=$2 and waiting_at is not null returning true`,
  () => true,
);

// Only these traversals will ask again before sending under a new approval. Read the gate without
// locking it: the desk takes approval locks before the label lock that orders competing claims.
const afterApproval = "t.kind='delivery' and starts_with(t.traversal_id,'trv_after_approval_')";
const shipGate = `select a.approval_id,a.state,a.opened_at,a.changed_at
  from public.approvals a join public.ship_records r
    on r.project_id=a.project_id and r.kind='assessment' and r.subject_id=a.approval_id
  where a.project_id=t.project_id and a.item_id=t.item_id and a.run_id is null and a.scope->>'kind'='gate'
    and r.body->>'bindingDigest'=a.binding_digest
    and r.body#>>'{assessment,approvalId}'=a.approval_id
    and r.body#>>'{assessment,scopeDigest}'=a.scope->>'scopeDigest'
    and r.body#>>'{assessment,gateKind}'='ship'
    and r.body#>'{assessment,scope}'=jsonb_build_object(
      'projectId',t.project_id::text,'itemId',t.item_id,'traversalId',t.traversal_id)`;
// A new gate can open in the same millisecond the last one was consumed.
const standingClaim = `exists(with gates as (${shipGate})
  select from gates a where a.approval_id=t.claim_id
    and (a.state='approved' or (a.state='consumed' and not exists(
      select from gates n where n.approval_id<>a.approval_id
        and (n.state in ('pending','approved') or n.opened_at>a.changed_at)))))`;

// Check the shipment and the loss of approval on the same snapshot. The broker can change both.
const lapsedDelivery = `i.status='running' and i.route -> -1 ->> 'traversalId'=t.traversal_id
     and t.active and not ${waiting} and t.claim_id is not null and ${afterApproval}
     and not ${standingClaim}
     and not exists(select from (${shipments}) s where s.item_id=t.item_id)`;
export const clearLapsedDelivery = declare<[], void>(
  "callback",
  `update public.stage_turns t set claim_id=null,claimed_at=null
   from public.items_projection i
   where (i.project_id,i.item_id)=(t.project_id,t.item_id) and ${lapsedDelivery}`,
  () => {},
);
export const blockedTurn = declare<[TurnKind], boolean>(
  "callback",
  `with queued as (${queuedMerges})
   select from public.stage_turns t join public.items_projection using(project_id,item_id)
   where active and not ${waiting} and kind=$1 and claim_id is not null
     and (kind='delivery' and not exists(select from queued q where q.item_id=t.item_id)
       or kind='agent' and status in ('failed','cancelled','closed','delivered'))
   union all select from (${shipments}) s where $1='delivery'
     and not exists(select from queued q where q.operation_id=s.operation_id) limit 1`,
  () => true,
);

// An agent can leave its host occupied after recording its end. Only the worker can prove cleanup.
// A delivery has no host. Check it again when the last approval closes, under that approval's lock.
export const releaseFinished = declare<[string], void>(
  "callback",
  `update public.stage_turns t set active=false,released_at=clock_timestamp()
   where t.item_id=$1 and active and (kind='delivery' or claim_id is null)
     and exists(select from public.items_projection i where i.item_id=t.item_id and i.status in ('delivered','failed','closed','cancelled'))
     and not exists(select from public.approvals a where a.item_id=t.item_id and a.state in ('pending','approved'))
     and not exists(select from (${shipments}) s where s.item_id=t.item_id)`,
  () => {},
);
export const releaseStageTurn = declare<[string, string], TurnKind>(
  "callback",
  `update public.stage_turns set active=false,released_at=clock_timestamp()
   where item_id=$1 and traversal_id=$2 and active returning kind`,
  ({ kind }) => {
    if (kind !== "agent" && kind !== "delivery") throw new Error("Invalid stage turn");
    return kind;
  },
);
export const queueStageTurn = declare<[string, string, string, TurnKind, boolean], void>(
  "callback",
  `insert into public.stage_turns(project_id,item_id,traversal_id,kind,sequence,returned,active,queued_at)
   select $1,$2,$3,$4,coalesce(max(sequence),0)+1,$5,true,clock_timestamp()
   from public.stage_turns where project_id=$1`,
  () => {},
);
export const stageTurn = declare<
  [string, string],
  { claimId: string | null; status: ItemState; kind: TurnKind; waiting: boolean; requested: boolean }
>(
  "callback",
  `select case when not (${afterApproval}) or ${standingClaim} then t.claim_id end as claim_id,t.kind,i.status,
     w.waiting_at is not null as waiting,w.requested_at is not null as requested
   from public.stage_turns t join public.items_projection i using(project_id,item_id)
   left join public.delivery_waits w using(project_id,item_id,traversal_id)
   where t.item_id=$1 and t.traversal_id=$2 and t.active and i.route -> -1 ->> 'traversalId'=t.traversal_id`,
  ({ claim_id: claimId, status, kind, waiting, requested }) => {
    if (
      typeof waiting !== "boolean" ||
      typeof requested !== "boolean" ||
      (kind !== "delivery" && kind !== "agent") ||
      (claimId !== null && !validateId(claimId)) ||
      !validateItemState(status)
    )
      throw new Error("Invalid stage claim");
    return { claimId, status, kind, waiting, requested };
  },
);
export const claimStageTurn = declare<[string, string, string], boolean>(
  "callback",
  `update public.stage_turns t set claim_id=$3,claimed_at=clock_timestamp()
   where item_id=$1 and traversal_id=$2 and active and claim_id is null and not ${waiting}
     and (not (${afterApproval}) or exists(${shipGate} and a.approval_id=$3 and a.state='approved'))
   returning true`,
  () => true,
);
// A lapsed claim is only marked here: the next grant clears it. Others can outlive a running item.
export const deliveryClaims = declare<
  [],
  { lapsed: boolean; claim: { itemId: ItemId; stageId: string; claimedAt: string } }
>(
  "callback",
  `select item_id, claimed_at, t.traversal_id, i.route -> -1 as visit, ${lapsedDelivery} as lapsed
   from public.stage_turns t join public.items_projection i using(project_id,item_id)
   where t.active and not ${waiting} and t.kind='delivery' and t.claim_id is not null order by claimed_at,item_id`,
  ({ item_id: itemId, claimed_at: at, traversal_id, visit, lapsed }) => {
    if (
      !validateItemId(itemId) ||
      !(at instanceof Date) ||
      !traversal(visit) ||
      visit.traversalId !== traversal_id ||
      typeof lapsed !== "boolean"
    )
      throw new Error("Invalid delivery claim");
    return { lapsed, claim: { itemId, stageId: visit.stageId, claimedAt: at.toISOString() } };
  },
);
export const anyShipment = declare<[], boolean>("callback", `select from (${shipments}) s limit 1`, () => true);

export const stageTurns = declare<
  [kind: TurnKind, contendersOnly: boolean],
  { itemId: string; traversalId: string; sequence: number; returned: boolean; held: boolean }
>(
  "callback",
  `select item_id,traversal_id,sequence,returned,claim_id is not null as held
   from public.stage_turns t join public.items_projection i using(project_id,item_id)
   where t.kind=$1 and t.active and not ${waiting} and (t.claim_id is not null or i.status = 'running')
     and (not $2 or not (${afterApproval}) or exists(${shipGate} and a.state='approved'))
   order by returned desc,sequence`,
  ({ item_id: itemId, traversal_id: traversalId, sequence, returned, held }) => {
    if (!validateId(itemId) || !validateId(traversalId) || typeof returned !== "boolean" || typeof held !== "boolean")
      throw new Error("Invalid stage turn");
    return { itemId, traversalId, sequence: counter(sequence), returned, held };
  },
);

export const saveOutput = declare<[string, string, string, string, string, string | null], boolean>(
  "callback",
  `insert into public.stage_outputs values ($1,$2,$3,$4,$5,$6) on conflict do nothing returning true`,
  () => true,
);
export const matchingOutput = declare<[string, string, string, string, string | null], boolean>(
  "callback",
  "select 1 from public.stage_outputs where item_id=$1 and traversal_id=$2 and output_id=$3 and output_ref=$4 and head_revision is not distinct from $5",
  () => true,
);

interface Output {
  outputId: string;
  outputRef: string;
  traversalId: string;
  headRevision: string | null;
}
export const outputs = declare<[string], Output>(
  "callback",
  `
 select latest.output_id,latest.output_ref,latest.traversal_id,latest.head_revision from (
 select distinct on (o.output_id) i.project_id,o.output_id,o.output_ref,o.traversal_id,o.head_revision
 from public.items_projection i
 cross join lateral jsonb_array_elements(i.route) with ordinality r(step,seq)
 join public.stage_outputs o on o.project_id=i.project_id and o.item_id=i.item_id and o.traversal_id=r.step->>'traversalId'
 where i.item_id=$1 order by o.output_id,r.seq desc
 ) latest join public.visible_artifacts a on a.project_id=latest.project_id and a.id=latest.output_ref order by latest.output_id`,
  (row) => {
    const { output_id: outputId, output_ref: outputRef, traversal_id: traversalId, head_revision: headRevision } = row;
    if (
      !validateId(outputId) ||
      !validateId(outputRef) ||
      !validateId(traversalId) ||
      (headRevision !== null && !validateId(headRevision))
    )
      throw new Error("Invalid output");
    return { outputId, outputRef, traversalId, headRevision };
  },
);

export interface TraversalRun {
  readonly itemId: string;
  readonly runId: RunId;
  readonly assignmentId: AssignmentId;
  readonly provider: string;
  /** The state of the run machine. */
  readonly phase: string;
  /** The commit that the run's stored change summary is of. Null for a run that committed no change. */
  readonly headRevision: string | null;
}
/**
 * The runs of one traversal of each named item: the two lists go together. The last run of each assignment is the one
 * that began last, whether it took a turn or not.
 */
export const traversalRuns = declare<
  [items: readonly string[], traversals: readonly string[]],
  TraversalRun & { readonly reserved: boolean }
>(
  "callback",
  `select r.item_id,r.run_id,r.assignment_id,r.provider,f.run_state->>'tag' as phase,s.head_revision,
   exists(select from public.turns t
     where (t.project_id,t.run_id,t.assignment_id,t.generation,t.attempt_id)=
       (r.project_id,r.run_id,r.assignment_id,f.generation,f.attempt_id)
     and t.reserved and t.sealed_digest is null
     and to_jsonb(t.logical_turn_seq)=(f.run_state#>'{turn,logicalTurnSeq}')) as reserved
 from public.runs r join public.run_fences f on (f.project_id,f.run_id)=(r.project_id,r.run_id)
 left join public.visible_change_summaries s on (s.project_id,s.item_id,s.head_revision)=(r.project_id,r.item_id,r.head_revision)
 where (r.item_id,r.traversal_id) in (select * from unnest($1::varchar[],$2::varchar[]))
 order by r.assignment_id,public.run_began_at(r.run_id),r.run_id`,
  ({
    item_id: itemId,
    run_id: runId,
    assignment_id: assignmentId,
    provider,
    phase,
    reserved,
    head_revision: headRevision,
  }) => {
    if (
      !validateId(itemId) ||
      !validateRunId(runId) ||
      !validateAssignmentId(assignmentId) ||
      !validateId(provider) ||
      typeof phase !== "string" ||
      typeof reserved !== "boolean" ||
      (headRevision !== null && !validateId(headRevision))
    )
      throw new Error("Invalid stored run");
    return { itemId, runId, assignmentId, provider, phase, reserved, headRevision };
  },
);
export const changeJournal = declare<[string, string], string>(
  "callback",
  `select t.checkpoint->'outcome'->>'resultRef' as journal from public.runs r
  join public.run_fences f using (project_id,run_id)
  join public.turns t using (project_id,run_id)
  where r.item_id=$1 and r.head_revision=$2 and f.run_state->>'tag'='completed'
    and t.checkpoint->'outcome'->>'turnOutcome'='result'
  order by public.run_began_at(r.run_id) desc,t.logical_turn_seq desc limit 1`,
  ({ journal }) => {
    if (typeof journal !== "string" || !/^journal-[0-9a-f]{64}$/.test(journal))
      throw new Error("Invalid change journal");
    return journal;
  },
);

/**
 * The last other pass with a finished change, optionally for one assignment. The stored route can't say it: it forgets a pass once
 * its stage is entered again.
 */
export const earlierPass = declare<[item: string, assignment: string | null, traversal: string], string>(
  "callback",
  `select r.traversal_id from public.runs r join public.run_fences f on (f.project_id,f.run_id)=(r.project_id,r.run_id)
 join public.visible_change_summaries s on (s.project_id,s.item_id,s.head_revision)=(r.project_id,r.item_id,r.head_revision)
 where r.item_id=$1 and ($2::varchar is null or r.assignment_id=$2) and r.traversal_id<>$3 and f.run_state->>'tag'='completed'
 order by public.run_began_at(r.run_id) desc,r.run_id desc limit 1`,
  ({ traversal_id: traversalId }) => {
    if (!validateId(traversalId)) throw new Error("Invalid stored run");
    return traversalId;
  },
);

export const saveReproduction = declare<[string, string, string, string], void>(
  "callback",
  "insert into public.untrusted_reproductions values ($1,$2,$3,$4)",
  () => {},
);
export const reproduction = declare<[string, string], UntrustedReproduction>(
  "callback",
  "select report from public.untrusted_reproductions where item_id=$1 and traversal_id=$2",
  ({ report }) => {
    if (!validateUntrustedReproduction(report)) throw new Error("Invalid untrusted reproduction report");
    return report;
  },
);
