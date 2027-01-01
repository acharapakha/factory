import {
  type AcceptedRevision,
  type IntakeRecord,
  type ItemId,
  type ItemState,
  type Labels,
  validateAcceptedRevision,
  validateContract,
  validateGateAssessment,
  validateId,
  validateIntakeRecord,
  validateItemId,
  validateItemState,
  validateLabels,
  validateWorkTicketUrl,
} from "@acharapakha/factory-contracts";
import { counter } from "./core.ts";
import { declare } from "./declare.ts";
import { MAY_HAVE_APPLIED } from "./effects.ts";
import { mergedItems } from "./items.ts";
import { retained, unsent } from "./work.ts";

/** The ticket as it was read at the start. Its text is untrusted, and its labels must go wherever the text goes. */
export interface IntakeTicket {
  readonly identifier: string;
  /** Only a start made automatically records the admission policy that allowed it. */
  readonly automaticRevision?: number;
  /** A local owner's exact returned change. Private to intake and workspace preparation. */
  readonly returned?: {
    readonly repository: string;
    readonly baseRevision: string;
    readonly headRevision: string;
    readonly journalId: string;
  };
  readonly objective: {
    readonly text: string;
    readonly labels: Labels;
    /** Only a retro whose agent may read none of the finished work. Its admission dismisses it. */
    readonly nothingReadable?: boolean;
  };
  /** Under the objective's labels. Absent for a start from before titles were kept. */
  readonly title?: string;
  readonly url?: string;
  /** Original state of the issue. Absent for starts before status tracking. */
  readonly tracker?: { readonly teamId: string; readonly stateId: string };
}
export interface Intake {
  readonly record: IntakeRecord;
  readonly ticket: IntakeTicket;
  readonly itemId: string;
  readonly tryNumber: number | null;
  readonly workType: string;
  /** Where the work starts from. Both are set when the intake is admitted. */
  readonly repository: string | null;
  readonly baseRevision: string | null;
}

export function isReturnedChange(v: unknown): v is NonNullable<IntakeTicket["returned"]> {
  if (
    !v ||
    typeof v !== "object" ||
    !("repository" in v && "baseRevision" in v && "headRevision" in v && "journalId" in v)
  )
    return false;
  const { repository, baseRevision, headRevision, journalId } = v;
  const revision = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
  return (
    validateId(repository) &&
    typeof baseRevision === "string" &&
    revision.test(baseRevision) &&
    typeof headRevision === "string" &&
    revision.test(headRevision) &&
    headRevision.length === baseRevision.length &&
    typeof journalId === "string" &&
    /^returned-[a-f0-9]{64}$/.test(journalId)
  );
}

function isTicket(v: unknown): v is IntakeTicket {
  if (!v || typeof v !== "object" || !("identifier" in v) || !("objective" in v)) return false;
  const { identifier, objective } = v;
  if (
    "automaticRevision" in v &&
    (typeof v.automaticRevision !== "number" || !Number.isSafeInteger(v.automaticRevision) || v.automaticRevision < 1)
  )
    return false;
  if ("returned" in v && !isReturnedChange(v.returned)) return false;
  if ("tracker" in v) {
    const { tracker } = v;
    if (
      !tracker ||
      typeof tracker !== "object" ||
      !("teamId" in tracker && validateId(tracker.teamId)) ||
      !("stateId" in tracker && validateId(tracker.stateId))
    )
      return false;
  }
  if ("title" in v && typeof v.title !== "string") return false;
  if ("url" in v && !validateWorkTicketUrl(v.url)) return false;
  if (!validateId(identifier) || !objective || typeof objective !== "object") return false;
  if ("nothingReadable" in objective && typeof objective.nothingReadable !== "boolean") return false;
  return (
    "text" in objective &&
    typeof objective.text === "string" &&
    "labels" in objective &&
    validateLabels(objective.labels)
  );
}
const optional = (v: unknown): v is string | null => v === null || validateId(v);

const columns = "record,ticket,item_id,try_number,work_type,repository,base_revision";
function decode(row: Readonly<Record<string, unknown>>): Intake {
  const {
    record,
    ticket,
    item_id: itemId,
    try_number: tryNumber,
    work_type: workType,
    repository,
    base_revision: baseRevision,
  } = row;
  if (
    !validateIntakeRecord(record) ||
    !validateContract("urn:factory:intake:IntakeRecord:1", record).ok ||
    !isTicket(ticket) ||
    !validateId(itemId) ||
    (tryNumber !== null && (typeof tryNumber !== "number" || !Number.isSafeInteger(tryNumber) || tryNumber < 1)) ||
    !validateId(workType) ||
    !optional(repository) ||
    !optional(baseRevision)
  )
    throw new Error("Invalid stored intake");
  return { record, ticket, itemId, tryNumber, workType, repository, baseRevision };
}

export const lockEndedItem = declare<[string], boolean>(
  "callback",
  `select from public.items_projection i where item_id=$1 and status in ('cancelled','failed')
    and not exists(select from public.takeover_resolutions r where r.item_id=i.item_id) for update`,
  () => true,
);
export const lockActiveTakeoverItem = declare<[string], string>(
  "callback",
  `select revision::text as revision from public.items_projection
    where item_id=$1 and status not in ('stopping','failed','cancelled','delivered','closed') for update`,
  ({ revision }) => {
    if (typeof revision !== "string" || !/^\d+$/.test(revision)) throw new Error("Invalid item revision");
    return revision;
  },
);
export const takeOver = declare<[string, string, string], void>(
  "callback",
  `insert into public.item_takeovers (project_id,item_id,command_key,taken_at)
    values ($1,$2,$3,clock_timestamp()) on conflict do nothing`,
  () => {},
);

export const unresolvedTakeover = declare<[string], boolean>(
  "callback",
  "select from public.item_takeovers t left join public.takeover_resolutions r using(project_id,item_id) where t.item_id=$1 and r.resolution is null",
  () => true,
);
export const resolveTakeover = declare<[string, string, string, string], void>(
  "callback",
  "insert into public.takeover_resolutions(project_id,item_id,resolution,command_key,resolved_at) values ($1,$2,$3,$4,clock_timestamp())",
  () => {},
);

/** One start of a project is decided at a time. */
export const lockStarts = declare<[string], void>(
  "callback",
  "select pg_advisory_xact_lock(hashtextextended($1, 3))",
  () => {},
);

export interface AdmissionPolicy {
  readonly mode: "manual" | "auto";
  readonly maxOpen: number;
  readonly revision: number;
  readonly draining: boolean;
}

export const admissionPolicy = declare<[], AdmissionPolicy>(
  "callback",
  "select mode,max_open,revision,draining from public.admission_policy",
  ({ mode, max_open: maxOpen, revision, draining }) => {
    if (
      (mode !== "manual" && mode !== "auto") ||
      typeof maxOpen !== "number" ||
      !Number.isSafeInteger(maxOpen) ||
      maxOpen < 1 ||
      typeof revision !== "number" ||
      !Number.isSafeInteger(revision) ||
      revision < 1 ||
      typeof draining !== "boolean"
    )
      throw new Error("Invalid stored admission policy");
    return { mode, maxOpen, revision, draining };
  },
);

export const saveAdmissionPolicy = declare<[string, string, number, number, boolean], void>(
  "callback",
  `insert into public.admission_policy (project_id,mode,max_open,revision,draining) values ($1,$2,$3,$4,$5)
   on conflict (project_id) do update set mode=excluded.mode,max_open=excluded.max_open,
     revision=excluded.revision,draining=excluded.draining`,
  () => {},
);

interface LatestTry extends Intake {
  readonly status: ItemState | null;
  /** Why the item ended, as a code. */
  readonly endReason: string | null;
  /** The relay knows the start never arrived. */
  readonly undelivered: boolean;
  readonly delayed?: boolean;
}
const undelivered = (alias: "i" | "newer") => `exists(select from public.outbox o
  where o.project_id=${alias}.project_id and o.kind=1
  and o.target_ref=${alias}.item_id and o.dedupe_key=${alias}.intake_id and o.state=3
  and ${unsent})`;
export const UNDELIVERED = undelivered("i");
const latest = `select i.${columns.replaceAll(",", ",i.")},p.status,p.end_reason,${UNDELIVERED} as undelivered,
 exists(select from public.outbox o where o.project_id=i.project_id and o.target_ref=i.item_id
   and o.dedupe_key=i.intake_id and o.kind=1 and o.state=1
   and o.created_at<=statement_timestamp()-interval '1 minute') as delayed
 from public.intakes i left join public.items_projection p on (p.project_id,p.item_id)=(i.project_id,i.item_id)
 where i.try_number is not null and`;
function decodeTry(row: Readonly<Record<string, unknown>>): LatestTry {
  const { status, end_reason: endReason, undelivered } = row;
  if ((status !== null && !validateItemState(status)) || !optional(endReason) || typeof undelivered !== "boolean")
    throw new Error("Invalid stored intake");
  return { ...decode(row), status, endReason, undelivered, delayed: row.delayed === true };
}
const owned = `i.item_id in (select item_id from public.item_takeovers
  left join public.takeover_resolutions using(project_id,item_id) where resolution is null or resolution='done')`;
export const heldTickets = declare<[string], Intake>(
  "callback",
  `select ${columns} from public.intakes i where connector_id=$1 and ${owned}
    and not exists(select from public.takeover_resolutions r where r.item_id=i.item_id and r.resolution='done')`,
  decode,
);
export const latestTry = declare<[string, string], LatestTry & { takenOver: boolean }>(
  "callback",
  `${latest.replace("select ", `select exists(select from public.intakes i where i.connector_id=$1 and i.source_object_id=$2 and ${owned}) taken_over,`)} i.connector_id=$1 and i.source_object_id=$2 order by i.try_number desc limit 1`,
  (row) => ({ ...decodeTry(row), takenOver: row.taken_over === true }),
);
/** Null for a try that never became an item. */
export const lastTryStates = declare<[string, readonly string[]], { id: string; status: ItemState | null }>(
  "callback",
  `select distinct on (i.source_object_id) i.source_object_id as id,p.status from public.intakes i
   left join public.items_projection p on (p.project_id,p.item_id)=(i.project_id,i.item_id)
   where i.try_number is not null and i.connector_id=$1 and i.source_object_id=any($2)
   order by i.source_object_id,i.try_number desc`,
  ({ id, status }) => {
    if (!validateId(id) || (status !== null && !validateItemState(status))) throw new Error("Invalid stored intake");
    return { id, status };
  },
);
/** How many tries a suggestion has had. A cancelled one says nothing about the suggestion, so it doesn't count. */
export const countedSuggestionTries = declare<[string, string], number>(
  "callback",
  `select count(*)::int as tries from public.intakes i
   left join public.items_projection p on (p.project_id,p.item_id)=(i.project_id,i.item_id)
   where i.try_number is not null and i.connector_id=$1 and i.source_object_id=$2
     and not exists(select from public.item_takeovers where item_id=i.item_id)
     and p.status is distinct from 'cancelled'`,
  ({ tries }) => {
    if (typeof tries !== "number") throw new Error("Invalid stored intake");
    return tries;
  },
);
/**
 * What rules out another try whatever end was recorded: a merge that may have reached the host (its answer or a later look
 * can contradict a probe that found nothing), a cancelled run or a declined direction, and a turn refused for its cost.
 */
export const ruledOut = declare<[string], boolean>(
  "callback",
  `select from public.operations o cross join lateral jsonb_array_elements(o.proposal->'steps') step
   left join public.steps s on (s.project_id,s.operation_id,s.step_id)=(o.project_id,o.operation_id,step->>'stepId')
   where o.proposal#>>'{scope,itemId}'=$1 and o.state<>'planned'
     and step->>'actionContract'='merge' and (${MAY_HAVE_APPLIED}
       or jsonb_path_exists(o.body,'$.attempts[*] ? (@.request.stepId==$id && exists(@.receipt))',
         jsonb_build_object('id',step->'stepId'))
       or (select seen->'result'->>'variant'<>'absent'
         from jsonb_array_elements(o.body->'observations') with ordinality probes(seen,n)
         where seen->>'stepId'=step->>'stepId'
           and (seen->'result'->>'variant'<>'absent' or seen->'result'->'authoritative'='true'::jsonb)
         order by n desc limit 1))
   union all select from public.research_directions where item_id=$1 and choice='decline'
   union all select from public.outbox where target_ref=$1 and contract='urn:factory:pipeline:OwnerCommand:1'
     and payload->>'variant'='cancel' and payload ? 'runId' and delivery_outcome='applied'
   union all select from public.turn_meter join public.runs using(project_id,run_id)
     where item_id=$1 and decision<>'allow' limit 1`,
  () => true,
);
export const waitingForStep = declare<[], string>(
  "callback",
  "select item_id from public.human_steps where waiter='waiting'",
  ({ item_id }) => String(item_id),
);
/** Every try of the project that may still be at work. */
export const openTries = declare<[], LatestTry>(
  "callback",
  `${latest} (coalesce(p.status,'received') not in ('closed','failed','cancelled')
     or p.item_id in (${retained}))
   and not (p.status is null and i.record->>'disposition'='dismissed') order by i.received_at,i.intake_id`,
  decodeTry,
);
// A merged item only waits for the target branch or its repair. It never needs its place again, so it has no mark.
export const deliveryWaits = declare<[], { itemId: string; requestedAt: Date | null }>(
  "callback",
  `select item_id,requested_at from public.delivery_waits w
   join public.stage_turns using(project_id,item_id,traversal_id)
   where active and waiting_at is not null
   union all select item_id,null from ${mergedItems}`,
  ({ item_id: itemId, requested_at: requestedAt }) => {
    if (
      !validateId(itemId) ||
      !(requestedAt === null || (requestedAt instanceof Date && Number.isFinite(requestedAt.getTime())))
    )
      throw new Error("Invalid delivery wait");
    return { itemId, requestedAt };
  },
);
// A start occupies the agent before its first traversal. The intake itself holds that place,
// so a dismissal or proved non-delivery frees it without a separate cleanup step.
export const occupiedAgents = declare<[readonly string[]], number>(
  "callback",
  `select count(*) as occupied from (
     select item_id from public.stage_turns where active and kind='agent'
     union select id from unnest($1::varchar[]) as pending(id)
     where not exists(
       select from public.stage_turns t left join public.items_projection i using(project_id,item_id)
       where t.kind='delivery' and t.item_id=pending.id
         and (t.active or t.traversal_id=i.route->-1->>'traversalId')
     )
   ) agents`,
  ({ occupied }) => counter(occupied),
);

// The accepted record names an approval, not an item. Follow its assessment to the item's current route,
// including when the item ended before it could record the stage evidence.
const acceptance = `public.ship_records a join public.ship_records r on r.kind='accepted'
      and r.body->>'integrityDecisionRef'=a.subject_id and r.subject_id=r.body->>'revisionRef'
      and r.record_id=r.body->>'revisionDigest'
      where a.kind='assessment' and a.subject_id=a.body#>>'{assessment,approvalId}'
      and a.body#>>'{assessment,gateKind}'='ship' and a.body#>>'{assessment,scope,projectId}'=p.project_id::text
      and a.body#>>'{assessment,scope,itemId}'=p.item_id
      and exists(select from jsonb_array_elements(p.route) e
        where e->>'traversalId'=a.body#>>'{assessment,scope,traversalId}')`;

/** An acceptance on the item's route. The caller still checks which traversal and revision it needs. */
export const acceptedOnRoute = declare<
  [string],
  {
    revisionRef: string;
    traversalId: string;
    target: AcceptedRevision["target"];
  }
>(
  "callback",
  `select proof.* from public.items_projection p cross join lateral
   (select r.body revision,a.body->'assessment' assessment from ${acceptance}) proof
   where p.item_id=$1`,
  ({ revision, assessment }) => {
    if (!validateAcceptedRevision(revision) || !validateGateAssessment(assessment) || !assessment.scope.traversalId)
      throw new Error("Invalid acceptance");
    return { revisionRef: revision.revisionRef, traversalId: assessment.scope.traversalId, target: revision.target };
  },
);

export const repairWaits = declare<[string, readonly string[]], { itemId: string; reason: string }>(
  "callback",
  `select i.source_object_id,i.ticket->>'identifier' as identifier from public.intakes i
   left join public.items_projection p on (p.project_id,p.item_id)=(i.project_id,i.item_id)
   where i.connector_id=$1 and i.source_object_id=any($2) and i.try_number=1
     and coalesce(p.status,'received') not in ('closed','failed','cancelled')
     and not (p.status is null and (i.record->>'disposition'='dismissed' or ${UNDELIVERED}))`,
  ({ source_object_id: itemId, identifier }) => {
    if (!validateItemId(itemId) || !validateId(identifier) || !identifier.startsWith("repair:"))
      throw new Error("Invalid repair");
    return { itemId, reason: `main_${identifier}` };
  },
);

export const originalStart = declare<[string, string, boolean], Record<string, unknown>>(
  "callback",
  `select o.preconditions->'start' as input from public.outbox o
 left join public.items_projection p on p.item_id=o.target_ref and p.project_id=o.project_id
 where o.kind=1 and o.dedupe_key=$1 and o.target_ref=$2 and o.contract='urn:factory:pipeline:BoundIntakeSignal:1'
 and (not $3 or p.status in ('running','paused'))`,
  ({ input }) => {
    if (!input || typeof input !== "object") throw new Error("Invalid original start");
    return { ...input };
  },
);

// A closed dependency with no local history needs only the tracker's proof. For a local
// predecessor, require confirmation for the latest try, never a previous one. After a try that failed or was
// cancelled the factory never completes the ticket, so there the tracker's proof counts again.
export const unconfirmedBlockers = declare<[string, readonly string[]], string>(
  "callback",
  `select latest.source_object_id from (select distinct on (source_object_id) source_object_id,intake_id,project_id,item_id from public.intakes
     where connector_id=$1 and source_object_id=any($2) and try_number is not null
     order by source_object_id,try_number desc) latest
   where not exists(select from public.tracker_updates u
     where u.intake_id=latest.intake_id and u.desired='completed' and u.state='confirmed')
   and not exists(select from public.items_projection p
     where (p.project_id,p.item_id)=(latest.project_id,latest.item_id) and p.status in ('failed','cancelled'))`,
  ({ source_object_id }) => {
    if (!validateId(source_object_id)) throw new Error("Invalid stored blocker ID");
    return source_object_id;
  },
);

export const triesOfItems = declare<[readonly string[]], LatestTry>(
  "callback",
  `${latest} i.item_id=any($1)`,
  decodeTry,
);

/** The items that were started after the named one in the list, the newest start first. No row's place ever changes. */
export const startedItems = declare<
  [string | null, number, readonly string[], boolean],
  { itemId: ItemId; intake: LatestTry; startedAt: Date }
>(
  "callback",
  `${latest.replace("select ", "select i.received_at,")} i.intake_id in (
   select intake_id from public.intakes where try_number is not null
    and (item_id=any($3::varchar[]))=$4 and ($1::varchar is null
    or (received_at,intake_id)<(select received_at,intake_id from public.intakes where item_id=$1 and try_number is not null))
   order by received_at desc,intake_id desc limit $2)
  order by i.received_at desc,i.intake_id desc`,
  (row) => {
    const { item_id: itemId, received_at: startedAt } = row;
    if (!validateItemId(itemId) || !(startedAt instanceof Date)) throw new Error("Invalid stored intake");
    return { itemId, intake: decodeTry(row), startedAt };
  },
);

export const byIntake = declare<[string], Intake>(
  "callback",
  `select ${columns} from public.intakes where intake_id=$1 for update`,
  decode,
);
export const insertIntake = declare<
  [string, string, string, string, number | null, string, string, string, string, string],
  void
>("callback", "insert into public.intakes values ($1,$2,$3,$4,$5,$6,$7,$8,$9,null,null,$10)", () => {});
export const settleIntake = declare<[string, string, string | null, string | null], void>(
  "callback",
  "update public.intakes set record=$2,repository=$3,base_revision=$4 where intake_id=$1",
  () => {},
);

export type TrackerStatus = "started" | "completed" | "unstarted";
export interface TrackerUpdate {
  readonly itemId: string;
  readonly connectorInstanceId: string;
  readonly issueId: string;
  readonly teamId: string;
  readonly desired: TrackerStatus;
  readonly expectedStateId: string;
  readonly targetStateId: string | null;
  readonly state: "pending" | "sending" | "verifying" | "needs_owner";
  readonly reason: string | null;
  readonly claims: number;
  /** Read back the outstanding claim without retrying it. */
  readonly verifyOnly?: boolean;
  /** A confirmed takeover needs a fresh read before another update is queued. */
  readonly recheck?: boolean;
}
interface TrackerFacts {
  intakeId: string;
  source: Pick<TrackerUpdate, "itemId" | "connectorInstanceId" | "issueId" | "teamId">;
  status: ItemState | null;
  takenOver: boolean;
  ownerCompleted: boolean;
  accepted: boolean;
  /** Delivered work whose start has no stage that ships, such as a plan or a report. It never has a merge. */
  deliveredReport: boolean;
  unsettledMerge: boolean;
  previous: TrackerStatus | null;
  expectedStateId: string;
  update?: TrackerUpdate;
}
const isStatus = (v: unknown): v is TrackerStatus => v === "started" || v === "completed" || v === "unstarted";

// Match accepted records once for all tickets, by name only.
// Matching them per ticket made the time grow with the square of the ticket count.
export const trackerFacts = declare<[string | null], TrackerFacts>(
  "callback",
  `with proofs as materialized (
    select a.body#>>'{assessment,scope,itemId}' item_id,
      a.body#>>'{assessment,scope,traversalId}' traversal_id,
      r.record_id accepted_id,a.record_id assessment_id
    from public.ship_records a join public.ship_records r on r.kind='accepted'
      and r.body->>'integrityDecisionRef'=a.subject_id and r.subject_id=r.body->>'revisionRef'
      and r.record_id=r.body->>'revisionDigest'
    where a.kind='assessment' and a.subject_id=a.body#>>'{assessment,approvalId}'
      and a.body#>>'{assessment,gateKind}'='ship' and a.body#>>'{assessment,scope,projectId}'=a.project_id::text
  )
  select i.intake_id,i.item_id,i.connector_id,i.source_object_id,i.ticket#>>'{tracker,teamId}' team_id,
    coalesce(c.target_state_id,i.ticket#>>'{tracker,stateId}') expected,c.desired previous,p.status,
    (${owned}) taken_over,
    exists(select from public.takeover_resolutions r where r.item_id=i.item_id and r.resolution='done') owner_completed,
    u.desired,u.expected_state_id,u.target_state_id,u.state,u.reason,u.claims,
    proof.revision,proof.assessment,
    p.status in ('delivered','closed') and exists(select from public.outbox o
      where o.project_id=i.project_id and o.kind=1 and o.target_ref=i.item_id and o.dedupe_key=i.intake_id
        and jsonb_typeof(o.preconditions#>'{start,stagePlans}')='object'
        and not jsonb_path_exists(o.preconditions,'$.start.stagePlans.*.gates[*] ? (@ == "ship_gate")')) delivered_report,
    exists(select from public.operations o
      cross join lateral jsonb_array_elements(o.proposal->'steps') step
      left join public.steps s on (s.project_id,s.operation_id,s.step_id)=(o.project_id,o.operation_id,step->>'stepId')
      where o.proposal#>>'{scope,itemId}'=i.item_id
      and o.state in ('complete','needs_owner','in_progress','compensating')
      and step->>'actionContract'='merge' and ${MAY_HAVE_APPLIED}) unsettled_merge
  from public.intakes i left join public.items_projection p using(project_id,item_id)
  left join lateral (select r.body revision,a.body->'assessment' assessment from proofs
    join public.ship_records r on r.kind='accepted' and r.record_id=proofs.accepted_id
    join public.ship_records a on a.kind='assessment' and a.record_id=proofs.assessment_id
    where proofs.item_id=p.item_id
    and exists(select from jsonb_array_elements(p.route) e where e->>'traversalId'=proofs.traversal_id)
    limit 1) proof on true
  left join public.tracker_updates u on u.item_id=i.item_id and u.state not in ('confirmed','superseded')
  left join lateral (select desired,target_state_id from public.tracker_updates
    where item_id=i.item_id and state='confirmed' order by confirmation desc limit 1) c on true
  where i.try_number is not null and i.record->>'disposition'='admitted' and i.ticket ? 'tracker'
    and ($1::varchar is null or i.item_id=$1) and not exists(
      select from public.intakes newer where newer.connector_id=i.connector_id
        and newer.source_object_id=i.source_object_id and newer.try_number>i.try_number
        and newer.record->>'disposition'<>'dismissed' and not ${undelivered("newer")})
    and not exists(select from public.takeover_resolutions r where r.item_id=i.item_id and r.resolution<>'done')
    and c.desired is distinct from 'completed'
    and (c.desired is distinct from 'unstarted' or proof.revision is not null or ${owned})
  order by i.received_at,i.intake_id`,
  (row) => {
    const {
      intake_id: intakeId,
      item_id: itemId,
      connector_id: connectorInstanceId,
      source_object_id: issueId,
      team_id: teamId,
      expected: expectedStateId,
      previous,
      status,
      revision,
      assessment,
      unsettled_merge: unsettledMerge,
    } = row;
    const accepted = validateAcceptedRevision(revision) && validateGateAssessment(assessment);
    if (
      !validateId(intakeId) ||
      !validateItemId(itemId) ||
      !validateId(connectorInstanceId) ||
      !validateId(issueId) ||
      !validateId(teamId) ||
      !validateId(expectedStateId) ||
      (previous !== null && !isStatus(previous)) ||
      (status !== null && !validateItemState(status)) ||
      typeof unsettledMerge !== "boolean"
    )
      throw new Error("Invalid tracker facts");
    const source = { itemId, connectorInstanceId, issueId, teamId };
    const facts = {
      intakeId,
      source,
      status,
      takenOver: row.taken_over === true,
      ownerCompleted: row.owner_completed === true,
      accepted,
      deliveredReport: row.delivered_report === true,
      unsettledMerge,
      previous,
      expectedStateId,
    };
    if (row.desired === null) return facts;
    return { ...facts, update: trackerUpdate(source, row) };
  },
);

function trackerUpdate(source: TrackerFacts["source"], row: Readonly<Record<string, unknown>>): TrackerUpdate {
  const { desired, state, expected_state_id: expected, target_state_id: targetStateId, reason, claims } = row;
  if (
    !isStatus(desired) ||
    !validateId(expected) ||
    !optional(targetStateId) ||
    !optional(reason) ||
    typeof claims !== "number" ||
    !Number.isSafeInteger(claims) ||
    claims < 0 ||
    (state !== "pending" && state !== "sending" && state !== "verifying" && state !== "needs_owner")
  )
    throw new Error("Invalid tracker update");
  return { ...source, desired, expectedStateId: expected, targetStateId, state, reason, claims };
}

// Include paused updates too, even when a later try temporarily hides the item from delivery.
export const outstandingTrackerUpdates = declare<[], TrackerUpdate>(
  "callback",
  `select u.*, i.connector_id,i.source_object_id,i.ticket#>>'{tracker,teamId}' team_id
   from public.tracker_updates u join public.intakes i using(project_id,intake_id)
   where u.state in ('pending','sending','verifying')`,
  (row) => {
    const { item_id: itemId, connector_id: connectorInstanceId, source_object_id: issueId, team_id: teamId } = row;
    if (!validateItemId(itemId) || !validateId(connectorInstanceId) || !validateId(issueId) || !validateId(teamId))
      throw new Error("Invalid tracker source");
    return trackerUpdate({ itemId, connectorInstanceId, issueId, teamId }, row);
  },
);

const switchedOff =
  "(tracker_updates.reason='status_updates_off' or starts_with(tracker_updates.reason,'status_updates_off_'))";
export const queueTrackerUpdate = declare<[string, string, string, TrackerStatus, string], boolean>(
  "callback",
  `with queued as (
     insert into public.tracker_updates(project_id,item_id,intake_id,desired,expected_state_id,state,claims)
     values ($1,$2,$3,$4,$5,'pending',0)
     on conflict (project_id,item_id,desired) do update set expected_state_id=excluded.expected_state_id,
       target_state_id=null,state='pending',reason=null,claims=0,confirmation=null
     where (tracker_updates.state='superseded' and ${switchedOff} is not true)
        or (tracker_updates.state='confirmed' and excluded.desired='started')
     returning true as queued
   )
   select * from queued
   union all select false from public.tracker_updates
   where project_id=$1 and item_id=$2 and desired=$4 and state='superseded' and ${switchedOff}`,
  ({ queued }) => {
    if (typeof queued !== "boolean") throw new Error("Invalid tracker queue result");
    return queued;
  },
);
// The project start lock orders confirmations. Take the version before reading the external ticket.
const trackerVersion = "select coalesce(max(confirmation),0) as version from public.tracker_updates";
export const readTrackerVersion = declare<[], number>("callback", trackerVersion, (row) => counter(row.version));

export const changeTrackerUpdate = declare<
  [string, TrackerStatus, TrackerUpdate["state"] | "confirmed" | "superseded", string | null, string | null],
  void
>(
  "callback",
  `update public.tracker_updates set state=$3,target_state_id=$4,reason=$5,
    claims=claims+case when $3::varchar='sending' then 1 else 0 end,
    confirmation=case when $3::varchar='confirmed' then (${trackerVersion})+1 end
    where item_id=$1 and desired=$2`,
  () => {},
);
// The sender can finish after switch-off, even after the next desired status replaced this one.
// Keep its read-back on the original claim. It cannot confirm, retry or change the newer update.
export const recordLateTrackerAnswer = declare<
  [string, TrackerStatus, number, string, string, string, string, string],
  boolean
>(
  "callback",
  `update public.tracker_updates u set reason=$8 from public.intakes i
   where u.item_id=$1 and u.desired=$2 and u.claims=$3 and u.target_state_id=$4
     and u.state in ('needs_owner','superseded') and u.reason='status_updates_off'
     and i.intake_id=u.intake_id and i.connector_id=$5 and i.source_object_id=$6 and i.ticket#>>'{tracker,teamId}'=$7
   returning true`,
  () => true,
);

export const trackerStartConflict = declare<[string, string, number], string>(
  "callback",
  `select u.state from public.tracker_updates u join public.intakes i using(project_id,intake_id)
   where i.connector_id=$1 and i.source_object_id=$2 and (u.state in ('sending','verifying') or u.confirmation>$3)
   order by u.confirmation nulls first limit 1`,
  ({ state }) => (state === "confirmed" ? "ticket_changed" : "tracker_write_unsettled"),
);
export const supersedeEarlierTries = declare<[string, string, number], void>(
  "callback",
  `update public.tracker_updates u set state='superseded' from public.intakes i
   where u.intake_id=i.intake_id and i.connector_id=$1 and i.source_object_id=$2 and i.try_number<$3
     and u.state in ('pending','needs_owner')`,
  () => {},
);
export const supersedeTrackerUpdates = declare<[string, TrackerUpdate["state"], TrackerStatus], void>(
  "callback",
  "update public.tracker_updates set state='superseded' where item_id=$1 and state=$2 and desired=$3",
  () => {},
);

// Before the first item row exists, its intake serializes step creation with stopping the item.
export const lockOrigin = declare<[string], void>(
  "callback",
  "select intake_id from public.intakes where item_id=$1 and try_number is not null for update",
  () => {},
);

// The same first-answer rule as recordAdmission. An item can stop before its first assessment returns.
export const dismissObserved = declare<[string, string], void>(
  "callback",
  `update public.intakes set record=record || jsonb_build_object('disposition','dismissed','rejectionRef',$2::text)
   where item_id=$1 and try_number is not null and record->>'disposition' in ('observed','held')`,
  () => {},
);
