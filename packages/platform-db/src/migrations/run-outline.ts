import type { Expansion } from "../schema.ts";

const latest =
  "CREATE INDEX session_assemblies_run ON public.session_assemblies USING btree (project_id, run_id, generation)";

// A control fact about an item has no input from a run or its assignment.
const labels = `
begin
 perform public.lock_labels();
 return coalesce((select jsonb_agg(labels) from public.context_label_events
   where project_id=current_setting('app.project_id')::uuid and aggregate_kind='item' and aggregate_id=$1), '[]'::jsonb);
end;`;

export const runOutline: Expansion = {
  tables: {},
  sql: [
    latest,
    `CREATE FUNCTION public.item_labels(text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$${labels}$$`,
    "GRANT EXECUTE ON FUNCTION public.item_labels(text) TO factory_app",
  ],
  facts: [
    ["index", "session_assemblies", latest],
    ["routine", "public", "item_labels", "text", "jsonb", labels],
    ["grant", "function", "public", "item_labels", "text", "factory_app", "EXECUTE"],
  ],
};
