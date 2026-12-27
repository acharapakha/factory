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
  "update public.human_steps set state=$2, waiter=$2, progress=null, outcome=$3, revision=revision+1 where step_id=$1",
  () => {},
);
