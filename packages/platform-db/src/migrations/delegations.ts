import type { Expansion } from "../schema.ts";
import { turnFields, turnKey } from "./runs.ts";
import { id, key, scoped } from "./scoped.ts";

const slot = { ...turnFields, publication_slot: "bigint" };
const origin = key(...Object.keys(slot));
// The app can insert a plan but cannot read its text until the checkpoint promotes it.
const published = `
begin
 return (select p.plan from public.delegation_plans p
 join public.staged_messages s using(project_id,assignment_id,logical_turn_seq,publication_slot)
 join public.turns t using(project_id,assignment_id,logical_turn_seq)
 where p.project_id=current_setting('app.project_id')::uuid
 and p.assignment_id=$1 and p.logical_turn_seq=$2 and p.publication_slot=$3
 and s.tool='delegate' and s.request->>'state'='posted' and s.request->>'dispositionRef'=t.checkpoint_id
 and t.checkpoint->'outcome'->>'turnOutcome'='result');
end;`;
const args = "text, bigint, bigint";

// Only the labels and their covering digest can change, while the item is in this pass and it alone owns the head.
const raiseArgs = "text, text, text, bytea, jsonb";
const raise = `
declare
 p uuid := current_setting('app.project_id')::uuid;
begin
 if not exists(select from public.items_projection where project_id=p and item_id=$1
  and status in ('running','stopping','paused') and route->-1->>'traversalId'=$3)
 or not exists(select from public.runs where project_id=p and item_id=$1 and head_revision=$2 and traversal_id=$3)
 or exists(select from public.runs where project_id=p and item_id=$1 and head_revision=$2 and traversal_id<>$3)
 or exists(select from public.stage_finals where project_id=p and item_id=$1 and (head_revision=$2 or traversal_id=$3))
 then return false; end if;
 update public.change_summaries set summary_digest=$4,body=jsonb_set(body,'{labels}',$5)
 where project_id=p and item_id=$1 and head_revision=$2
 and ($5->'uSources') @> (body->'labels'->'uSources') and ($5->'sSources') @> (body->'labels'->'sSources')
 and ($5->>'untrusted')::boolean >= (body->'labels'->>'untrusted')::boolean
 and ($5->>'sensitive')::boolean >= (body->'labels'->>'sensitive')::boolean;
 return found;
end;`;

export const delegations: Expansion = {
  tables: {
    delegation_plans: scoped("messaging", { ...slot, plan: "jsonb" }, Object.keys(slot), {
      unique: [{ columns: turnKey }],
      references: { staged_messages: origin },
      rights: [{ feature: "messaging", insert: [...origin, "plan"] }],
    }),
    // Zero holds the admission decision. Part i ends at i+1. An indexed round pins its start at -(i+1).
    delegation_steps: scoped(
      "pipeline",
      { ...slot, position: "integer", body: "jsonb" },
      [...Object.keys(slot), "position"],
      {
        references: { delegation_plans: origin },
      },
    ),
    stage_finals: scoped(
      "pipeline",
      { item_id: id, traversal_id: id, run_id: id, checkpoint_id: id, head_revision: id },
      ["item_id", "traversal_id"],
      {
        references: { runs: key("run_id"), change_summaries: key("item_id", "head_revision") },
        foreignKeys: [{ table: "turns", columns: key("checkpoint_id"), target: key("checkpoint_id") }],
      },
    ),
  },
  sql: [
    `CREATE FUNCTION public.raise_summary_labels(${raiseArgs}) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$${raise}$$`,
    `GRANT EXECUTE ON FUNCTION public.raise_summary_labels(${raiseArgs}) TO factory_app`,
    `CREATE FUNCTION public.published_delegation(${args}) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$${published}$$`,
    `GRANT EXECUTE ON FUNCTION public.published_delegation(${args}) TO factory_app`,
  ],
  facts: [
    ["routine", "public", "raise_summary_labels", raiseArgs, "boolean", raise],
    ["grant", "function", "public", "raise_summary_labels", raiseArgs, "factory_app", "EXECUTE"],
    ["routine", "public", "published_delegation", args, "jsonb", published],
    ["grant", "function", "public", "published_delegation", args, "factory_app", "EXECUTE"],
  ],
};
