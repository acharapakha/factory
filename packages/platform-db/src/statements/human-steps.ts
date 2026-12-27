import {
  type AssignmentId,
  type ExternalObservation,
  type ItemId,
  type OpenStepResult,
  type Scope,
  validateAssignmentId,
  validateExternalObservation,
  validateItemId,
  validateOpenStepResult,
  validateScope,
} from "@acharapakha/factory-contracts";
import { grantKind, instanceProject, live } from "../directory.ts";
import { counter } from "./core.ts";
import { declare } from "./declare.ts";

// The worker and the owner's login can have different instance IDs. Keep the actual grant key.
export const create = declare<[string, string, string, string, string], boolean>(
  "callback",
  `insert into public.human_steps(project_id,step_id,item_id,assignment_id,owner_key,setup,state,waiter,revision)
   select $1,$2,$3,$4,p.id,$5,'preparing','waiting',1
   from public.principals p join public.project_grants g on g.principal_id=p.id
   join public.project_grants i on i.principal_id=p.id
   where g.target_project_id=$1 and i.target_project_id='${instanceProject}'
     and g.grant_kind=${grantKind.owner} and i.grant_kind=${grantKind.owner}
     and p.state=${live} and g.state=${live} and i.state=${live}
   on conflict do nothing returning true`,
  () => true,
);

interface Step {
  scope: Scope;
  itemId: ItemId;
  assignmentId: AssignmentId;
  schedule: OpenStepResult;
  target: unknown;
  withdrawn: boolean;
  closed: boolean;
  latest: ExternalObservation | null;
  observationSeq: number;
  noticeSeq: number;
  reportSeq: number;
}

export const lock = declare<[string], void>(
  "callback",
  "select step_id from public.human_steps where step_id=$1 for update",
  () => {},
);

// Read the histories on a fresh snapshot after acquiring the lock.
export const read = declare<[string], Step>(
  "callback",
  `select item_id,assignment_id,setup->'scope' as scope,setup->'schedule' as schedule,setup->'target' as target,
    waiter='cancelled' as withdrawn, outcome is not null as closed,
    (select observation from public.step_observations where step_id=$1 order by sequence desc limit 1) as latest,
    (select coalesce(max(sequence),0) from public.step_observations where step_id=$1) as observations,
    (select coalesce(max(sequence),0) from public.step_reports where step_id=$1) as judged,
    (select coalesce(max(sequence),0) from public.step_notices where step_id=$1) as notices
   from public.human_steps where step_id=$1`,
  ({
    item_id: itemId,
    assignment_id: assignmentId,
    scope,
    schedule,
    target,
    withdrawn,
    closed,
    latest,
    observations,
    notices,
    judged,
  }) => {
    if (
      !validateItemId(itemId) ||
      !validateAssignmentId(assignmentId) ||
      !validateScope(scope) ||
      !validateOpenStepResult(schedule) ||
      (latest !== null && !validateExternalObservation(latest)) ||
      typeof withdrawn !== "boolean" ||
      typeof closed !== "boolean"
    )
      throw new Error("Invalid human step");
    return {
      itemId,
      assignmentId,
      scope,
      schedule,
      target,
      withdrawn,
      closed,
      latest,
      observationSeq: counter(observations),
      noticeSeq: counter(notices),
      reportSeq: counter(judged),
    };
  },
);

export const observation = declare<[string, string, number, string], void>(
  "callback",
  "insert into public.step_observations values ($1,$2,$3,$4)",
  () => {},
);
export const notice = declare<[string, string, number, string], void>(
  "callback",
  "insert into public.step_notices values ($1,$2,$3,$4)",
  () => {},
);
export const progress = declare<[string, string, string], void>(
  "callback",
  "update public.human_steps set state=$2, progress=$3, revision=revision+1 where step_id=$1",
  () => {},
);
export const withdraw = declare<[string], void>(
  "callback",
  "update public.human_steps set waiter='cancelled', revision=revision+1 where step_id=$1",
  () => {},
);
export const close = declare<[string, string, string], void>(
  "callback",
  `with late as (
      update public.step_reports set disposition='late_report' where step_id=$1 and disposition='pending'
   ) update public.human_steps set state=$2, waiter=$2, progress=null, outcome=$3, revision=revision+1 where step_id=$1`,
  () => {},
);

export const ofItem = declare<[string], string>(
  "callback",
  "select step_id from public.human_steps where item_id=$1",
  ({ step_id }) => String(step_id),
);

// The child normally closes its own step. Only a terminal item transaction may close an orphan.
// It already holds the label lock, so retry instead of waiting behind a concurrent closing fact.
export const orphan = declare<[string], string>(
  "callback",
  "select step_id from public.human_steps where item_id=$1 and outcome is null for update nowait",
  ({ step_id }) => String(step_id),
);

// One open item per project and one step per item. A direct lookup also sees closed steps.
export const forOwner = declare<[string, string | null, string | null], Record<string, unknown>>(
  "callback",
  `select h.step_id,h.item_id,h.assignment_id,h.setup,h.state,h.waiter,h.revision,h.progress->>'nextCheckAt' as next,
      h.outcome->>'reason' as reason,
      (select observation from public.step_observations where step_id=h.step_id order by sequence desc limit 1) as latest,
      (select jsonb_build_object('notice',notice->>'notice','sentAt',notice->>'sentAt')
       from public.step_notices where step_id=h.step_id order by sequence desc limit 1) as notice
    from public.human_steps h
    where owner_key=decode($1,'hex') and ($3::text is null or item_id=$3)
      and (step_id=$2 or ($2::text is null and waiter='waiting'))`,
  ({ step_id, item_id, assignment_id, setup, state, waiter, revision, next, reason, latest, notice }) => {
    if (!setup || typeof setup !== "object") throw new Error("Missing step setup");
    const { recipe, instructions, createdAt } = setup as Record<string, unknown>;
    return {
      stepId: step_id,
      revision: String(revision),
      state,
      recipe,
      instructions,
      createdAt,
      ...(next !== null && { nextCheckAt: next }),
      ...(latest !== null && { lastObservation: latest }),
      ...(notice !== null && { latestNotice: notice }),
      ...(reason !== null && { closedReason: reason }),
      waiters: {
        items: [{ itemId: item_id, assignmentId: assignment_id, ...(waiter !== "waiting" && { endedAs: waiter }) }],
      },
    };
  },
);

export const assigned = declare<[string, string], { revision: string; late: boolean }>(
  "callback",
  `select revision,outcome is not null as late from public.human_steps
   where step_id=$1 and owner_key=decode($2,'hex') for update`,
  ({ revision, late }) => ({ revision: String(revision), late: late === true }),
);

// The step revision orders arrivals. Only the child allocates judgment sequences.
export const report = declare<[string, string, string, string], void>(
  "callback",
  `with changed as (
      update public.human_steps set revision=revision+1 where step_id=$1 returning project_id,revision
    ) insert into public.step_reports(project_id,step_id,report_id,revision,outcome,received_at,disposition)
      select project_id,$1,$2,revision,$3,clock_timestamp(),$4 from changed`,
  () => {},
);

export const judge = declare<[string, string, number, string], boolean>(
  "callback",
  `with judged as (
     update public.step_reports set sequence=$3,disposition=$4
     where step_id=$1 and report_id=$2 and disposition='pending' returning step_id
   ) update public.human_steps set revision=revision+1 where step_id in (select step_id from judged) returning true`,
  () => true,
);

export const reports = declare<[string, string | null], { revision: string; item: object }>(
  "callback",
  `select revision,report_id,outcome,received_at,disposition from public.step_reports
    where step_id=$1 and ($2::bigint is null or revision<$2) order by revision desc limit 101`,
  ({ revision, report_id: reportId, outcome, received_at: receivedAt, disposition }) => {
    if (!(receivedAt instanceof Date)) throw new Error("Invalid report time");
    return {
      revision: String(revision),
      item: { reportId, outcome, text: outcome, receivedAt: receivedAt.toISOString(), disposition },
    };
  },
);
