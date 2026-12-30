import {
  checkRules,
  type Digest,
  type EffectProposal,
  type OperationState,
  type StepScopeFacts,
  validateDigest,
  validateEffectProposal,
  validateId,
  validateOperationState,
  validateStepScopeFacts,
} from "@acharapakha/factory-contracts";
import { counter } from "./core.ts";
import { declare } from "./declare.ts";

// Match the operation's notApplied rule. A missing receipt proves nothing.
export const MAY_HAVE_APPLIED = `(s.receipt->>'applied'='not_applied' and (
  s.receipt->>'tag' in ('proposed','authorized','denied') or
  (s.receipt->>'tag' in ('needs_owner','abandoned')
   and s.receipt->>'cause' in ('retry_budget_spent','absent_past_budget')))) is not true`;

/** The owner dealt with a found write themselves. What it did stays unknown, but it holds nothing up any more. */
export const HANDLED = `receipt @> '{"tag":"abandoned","handled":"by_hand"}'`;

interface Saved {
  operationId: string;
  proposal: EffectProposal;
  state: OperationState;
  bindingDigest: Digest;
  steps: StepScopeFacts[];
  body: unknown;
}
export interface Invocation {
  approvalId: string;
  stepScopeDigest: Digest;
  state: "reserved" | "released" | "consumed";
}

export const serialize = declare<[string, string], void>(
  "callback",
  "select pg_advisory_xact_lock(hashtextextended($1::text||':'||$2::text,0))",
  () => {},
);
export const read = declare<[string | null, string | null], Saved>(
  "callback",
  `select o.*,(select jsonb_agg(s.facts order by s.ordinal) from public.steps s where s.operation_id=o.operation_id) as steps
 from public.operations o where operation_id=$1 or operation_key=$2`,
  ({ operation_id: operationId, proposal, state, binding_digest: bindingDigest, steps, body }) => {
    if (
      !validateId(operationId) ||
      !validateEffectProposal(proposal) ||
      checkRules(proposal).length ||
      !validateOperationState(state) ||
      !validateDigest(bindingDigest) ||
      !Array.isArray(steps) ||
      !steps.every(validateStepScopeFacts) ||
      steps.length !== proposal.steps.length ||
      steps.some(
        (s, i) =>
          s.stepId !== proposal.steps[i]?.stepId || s.operationKey !== proposal.operationKey || checkRules(s).length,
      )
    )
      throw new Error("Invalid stored effect");
    return { operationId, proposal, state, bindingDigest, steps, body };
  },
);
/** The broker's record of the operation that each item last asked its owner about. No other step reaches the host. */
export const bodiesOfItems = declare<[readonly string[]], { itemId: string; body: unknown }>(
  "callback",
  `select distinct on (a.item_id) a.item_id,o.body from public.approvals a
 cross join lateral jsonb_array_elements(a.scope->'steps') s
 join public.operations o on o.project_id=a.project_id and o.operation_key=s->>'operationKey'
 where a.item_id=any($1) and a.run_id is null order by a.item_id,a.opened_at desc,a.approval_id desc`,
  ({ item_id: itemId, body }) => {
    if (!validateId(itemId)) throw new Error("Invalid stored effect");
    return { itemId, body };
  },
);
// Use the item index on approvals and the operation key. A replacement approval can name the same operation.
const published = `from public.approvals a join public.operations o
 on o.project_id=a.project_id and o.body->>'approvalId'=a.approval_id`;
const completePublication = `where a.item_id=$1 and a.run_id is null and o.proposal->'scope'->>'itemId'=$1
 and o.state='complete' and o.proposal->>'effectClass'='open_pr'`;

export const publications = declare<[string], { openedAt: number; body: unknown }>(
  "callback",
  `select o.body, max(a.opened_at) as opened_at ${published}
   left join public.ship_records j on j.project_id=o.project_id and j.kind='joined' and j.subject_id=a.item_id
     and j.body#>>'{joined,headRevision}'=o.body#>>'{source,headRevision}'
   ${completePublication}
   group by o.project_id,o.operation_id order by opened_at desc,max((j.body#>>'{request,number}')::bigint) desc nulls last,o.operation_id`,
  ({ opened_at, body }) => ({ openedAt: counter(opened_at), body }),
);
export const hasPublication = declare<[string], boolean>(
  "callback",
  `select true ${published} ${completePublication} limit 1`,
  () => true,
);

export const publicationUpdates = declare<[string], unknown>(
  "callback",
  `select o.body from public.operations o
   where o.proposal->'scope'->>'itemId'=$1 and o.state in ('complete','abandoned','superseded_by_route')
     and exists(select from public.steps s where (s.project_id,s.operation_id)=(o.project_id,o.operation_id)
       and s.facts->>'action'='update_pr' and s.receipt->>'tag'='verified')`,
  ({ body }) => body,
);

export const lockSteps = declare<[string], void>(
  "callback",
  "select step_id from public.steps where operation_id=$1 order by step_id for update",
  () => {},
);
export const save = declare<[string, string, string, string, string, string, string, string], boolean>(
  "callback",
  `insert into public.operations values($1,$2,$3,$4,$5,$6,$7,$8)
 on conflict (project_id,operation_id) do update set proposal=excluded.proposal,state=excluded.state,binding_digest=excluded.binding_digest,body=excluded.body
 where operations.operation_key=excluded.operation_key and operations.input_digest=excluded.input_digest returning true`,
  () => true,
);
export const saveStep = declare<[string, string, string, number, string, string], void>(
  "callback",
  `insert into public.steps values($1,$2,$3,$4,$5,$6)
 on conflict (project_id,operation_id,step_id) do update set facts=excluded.facts,receipt=excluded.receipt`,
  () => {},
);
export const claim = declare<[string, string, string], boolean>(
  "callback",
  "insert into public.effect_commands values($1,$2,$3) on conflict do nothing returning true",
  () => true,
);
export const claimed = declare<[string, string], boolean>(
  "callback",
  "select true from public.effect_commands where command_id=$1 and operation_id=$2",
  () => true,
);
export const invocations = declare<[string], Invocation>(
  "callback",
  "select * from public.step_invocations where approval_id=$1 order by step_scope_digest",
  ({ approval_id: approvalId, step_scope_digest: stepScopeDigest, state }) => {
    if (
      !validateId(approvalId) ||
      !validateDigest(stepScopeDigest) ||
      !(state === "reserved" || state === "released" || state === "consumed")
    )
      throw new Error("Invalid stored invocation");
    return { approvalId, stepScopeDigest, state };
  },
);
export const otherWrite = declare<[string], boolean>(
  "callback",
  "select from public.step_invocations where operation_id<>$1 and state='reserved' limit 1",
  () => true,
);
export const invoke = declare<[string, string, string, string, string, string], boolean>(
  "callback",
  "select public.apply_invocation($1,$2,$3,$4,$5,$6) as saved",
  (r) => r.saved === true,
);
