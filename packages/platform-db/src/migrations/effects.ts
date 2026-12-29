import type { Expansion } from "../schema.ts";
import { id, key, scoped } from "./scoped.ts";

const broker = "platform";
// Only this primitive can change a count. The caller has persisted the new receipt in this transaction.
const applied = (spent: string, scope = "", capacity = "") => `
declare
 p uuid := current_setting('app.project_id')::uuid;
 a public.approvals%rowtype;
 s public.steps%rowtype;
begin
 select * into strict a from public.approvals where project_id=p and approval_id=$1 for update;
 select * into strict s from public.steps where project_id=p and operation_id=$3 and step_id=$4 for update;
 if $5='reserved' then${scope}
   insert into public.step_invocations
   select p,$1,$2,$3,$4,$5,$6 where a.state='approved' and s.receipt->>'tag'='dispatching'
     and exists(select from jsonb_array_elements(a.scope->'steps') e where e->>'stepScopeDigest'=$2
       and e->>'stepId'=$4 and e->>'operationKey'=s.facts->>'operationKey')
     and (select count(*) from public.step_invocations where project_id=p and approval_id=$1 and state<>'released'${capacity})
       < jsonb_array_length(a.scope->'steps')
   on conflict(project_id,approval_id,step_scope_digest) do update set state='reserved',attempt_ref=excluded.attempt_ref
   where step_invocations.state='released' and step_invocations.operation_id=$3 and step_invocations.step_id=$4
     and step_invocations.attempt_ref<>$6;
 else
   update public.step_invocations set state=$5 where project_id=p and approval_id=$1 and step_scope_digest=$2
     and operation_id=$3 and step_id=$4 and state='reserved' and attempt_ref=$6
     and (($5='consumed' and ${spent})
       or ($5='released' and s.receipt->>'applied'='not_applied'
         and (s.receipt->>'tag' in ('proposed','denied') or s.receipt->>'invocation'='released')));
 end if;
 return found;
end;`;
const seen = "s.receipt->>'tag' in ('observed','verified')";
const apply = applied(seen);
const args = "text, text, text, text, text, text";
export const effects: Expansion = {
  tables: {
    operations: scoped(
      broker,
      {
        operation_id: id,
        operation_key: id,
        input_digest: id,
        proposal: "jsonb",
        state: id,
        binding_digest: id,
        body: "jsonb",
      },
      ["operation_id"],
      { unique: [{ columns: key("operation_key") }] },
      ["proposal", "state", "binding_digest", "body"],
    ),
    effect_commands: scoped(broker, { command_id: id, operation_id: id }, ["command_id"], {
      references: { operations: key("operation_id") },
    }),
    steps: scoped(
      broker,
      {
        operation_id: id,
        step_id: id,
        ordinal: "integer",
        facts: "jsonb",
        receipt: "jsonb",
      },
      ["operation_id", "step_id"],
      { references: { operations: key("operation_id") }, unique: [{ columns: key("operation_id", "ordinal") }] },
      ["facts", "receipt"],
    ),
    step_invocations: scoped(
      broker,
      {
        approval_id: id,
        step_scope_digest: id,
        operation_id: id,
        step_id: id,
        state: id,
        attempt_ref: id,
      },
      ["approval_id", "step_scope_digest"],
      {
        rights: [
          {
            feature: broker,
            select: key("approval_id", "step_scope_digest", "operation_id", "step_id", "state", "attempt_ref"),
          },
        ],
        unique: [{ columns: key("operation_id", "attempt_ref") }],
        references: { approvals: key("approval_id"), steps: key("operation_id", "step_id") },
      },
    ),
  },
  sql: [
    `CREATE FUNCTION public.apply_invocation(${args}) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$${apply}$$`,
    `GRANT EXECUTE ON FUNCTION public.apply_invocation(${args}) TO factory_app`,
  ],
  facts: [
    ["routine", "public", "apply_invocation", args, "boolean", apply],
    ["grant", "function", "public", "apply_invocation", args, "factory_app", "EXECUTE"],
  ],
};

// A use can also be spent on a write that nobody can explain, once the owner has dealt with it by hand.
const withHandled = applied(`(${seen} or s.receipt @> '{"tag":"abandoned","handled":"by_hand"}')`);
export const handledEffects: Expansion = {
  tables: {},
  sql: [
    `CREATE OR REPLACE FUNCTION public.apply_invocation(${args}) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$${withHandled}$$`,
  ],
  facts: [["routine", "public", "apply_invocation", args, "boolean", withHandled]],
};

// Only this new expansion selects a joined scope. The original approval and its evidence never change.
const joined = applied(
  `(${seen} or s.receipt @> '{"tag":"abandoned","handled":"by_hand"}')`,
  `
   if a.scope#>>'{steps,0,operationKey}'<>s.facts->>'operationKey' then
     select r.body->'approvalScope' into a.scope from public.ship_records r
       join public.operations o on o.project_id=p and o.operation_id=$3
       where r.project_id=p and r.kind='assessment' and r.subject_id=o.operation_key
         and r.record_id=o.body->>'carriedAssessmentId'
         and r.body#>>'{carried,scopeDigest}'=a.scope->>'scopeDigest'
         and r.body#>>'{approvalScope,approvalId}'=$1 and r.body->>'bindingDigest'=o.binding_digest
         and r.body#>>'{assessment,scope,itemId}'=a.item_id
         and r.body#>>'{carried,proofs,0,joined}'=s.facts->>'artifactRevision'
         and exists(select from jsonb_array_elements(r.body#>'{approvalScope,steps}') e where e->>'stepScopeDigest'=$2);
     if not found then return false; end if;
   end if;
   -- No second operation can spend this decision. An update under the publication rule
   -- has its own uses and must finish before the next operation starts.
   if exists(select from public.step_invocations i join public.operations o using(project_id,operation_id)
      where i.project_id=p and i.approval_id=$1 and i.operation_id<>$3
        and not (o.state='complete' and o.proposal->>'effectClass'='open_pr')) then return false; end if;`,
  " and operation_id=$3",
);
export const joinedEffects: Expansion = {
  tables: {},
  sql: [
    `CREATE OR REPLACE FUNCTION public.apply_invocation(${args}) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$${joined}$$`,
  ],
  facts: [["routine", "public", "apply_invocation", args, "boolean", joined]],
};
