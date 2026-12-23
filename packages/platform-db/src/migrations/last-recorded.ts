import type { Expansion } from "../schema.ts";

// The last sign that a workflow was there: a fact of its item or run, or a delivery that it took.
const last = `
begin
 return greatest(
  (select max(f.committed_at) from public.fact_feed f
   where f.project_id=current_setting('app.project_id')::uuid and f.aggregate_kind=$1 and f.aggregate_id=$2),
  (select max(o.delivered_at) from public.outbox o
   where o.project_id=current_setting('app.project_id')::uuid and o.target_ref=$2));
end;`;
const result = "timestamp with time zone";

export const lastRecorded: Expansion = {
  tables: {},
  sql: [
    `CREATE FUNCTION public.last_recorded_at(text, text) RETURNS ${result} LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$${last}$$`,
    "GRANT EXECUTE ON FUNCTION public.last_recorded_at(text, text) TO factory_app",
  ],
  facts: [
    ["routine", "public", "last_recorded_at", "text, text", result, last],
    ["grant", "function", "public", "last_recorded_at", "text, text", "factory_app", "EXECUTE"],
  ],
};
