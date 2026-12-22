import type { Expansion } from "../schema.ts";
import { attemptFields, execution, turnFields, turnKey } from "./runs.ts";
import { id, key, scoped } from "./scoped.ts";

const slot = { ...turnFields, publication_slot: "bigint" };
const origin = key(...Object.keys(slot));
const presentation = key(...Object.keys(attemptFields));
const view = "SELECT project_id, message_id, body FROM public.messages";
// Before its assembly a run has no assignment here, but the run itself can already have received labels.
const labels = `
begin
 perform public.lock_labels();
 return coalesce((select jsonb_agg(e.labels) from public.context_label_events e
   left join public.runs r on r.project_id=e.project_id and r.run_id=$1
   where (e.aggregate_kind='run' and e.aggregate_id=$1)
     or (e.aggregate_kind='assignment' and e.aggregate_id=r.assignment_id)
     or (e.aggregate_kind='item' and e.aggregate_id=r.item_id)), '[]'::jsonb);
end;`;
export const channel: Expansion = {
  tables: {
    staged_messages: scoped(
      "messaging",
      { ...slot, tool: id, input_digest: "digest", request: "jsonb" },
      Object.keys(slot),
      {
        references: { turns: turnKey },
        unique: [{ columns: [...turnKey, "tool", "input_digest"] }],
      },
      ["request"],
    ),
    messages: scoped(
      "messaging",
      { message_id: id, ...slot, pipeline_id: id, sequence: "bigint", body: "jsonb" },
      ["message_id"],
      {
        unique: [{ columns: origin }, { columns: key("pipeline_id", "sequence") }],
        references: { staged_messages: origin },
        rights: [
          {
            feature: "messaging",
            insert: ["project_id", "message_id", ...Object.keys(slot), "pipeline_id", "sequence", "body"],
            select: ["pipeline_id", "sequence"],
          },
        ],
      },
    ),
    resolutions: scoped(
      "messaging",
      { ...turnFields, batch_id: id, objective_digest: "digest", batch: "jsonb" },
      Object.keys(turnFields),
      {
        nullable: ["batch_id", "objective_digest"],
        references: { turns: turnKey },
        unique: [{ columns: key("batch_id") }],
      },
    ),
    deliveries: scoped(
      "messaging",
      { delivery_id: id, message_id: id, ...turnFields, ...attemptFields, delivery: "jsonb" },
      ["delivery_id"],
      {
        nullable: ["logical_turn_seq", ...Object.keys(attemptFields)],
        references: { messages: key("message_id"), turns: turnKey },
        foreignKeys: [{ table: "attempts", columns: presentation, target: execution }],
        unique: [{ columns: key("message_id", "assignment_id") }],
        indexes: [{ columns: [...turnKey, "delivery_id"] }],
      },
      ["logical_turn_seq", ...Object.keys(attemptFields), "delivery"],
    ),
  },
  sql: [
    `CREATE FUNCTION public.run_labels(text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$${labels}$$`,
    "GRANT EXECUTE ON FUNCTION public.run_labels(text) TO factory_app",
    `CREATE VIEW public.visible_messages WITH (security_barrier=true) AS ${view}`,
    "GRANT SELECT ON public.visible_messages TO factory_app",
  ],
  facts: [
    ["routine", "public", "run_labels", "text", "jsonb", labels],
    ["grant", "function", "public", "run_labels", "text", "factory_app", "EXECUTE"],
    ["view", "visible_messages", `${view};`],
    ["grant", "view", "public", "visible_messages", "", "factory_app", "SELECT"],
  ],
};
