import type { Expansion } from "../schema.ts";

// When a fact was stored. An item names the fact of its last move, so this says since when it is where it is.
const time = `
begin
 return (select f.committed_at from public.fact_feed f
  where f.project_id=current_setting('app.project_id')::uuid and f.event_id=$1);
end;`;
const result = "timestamp with time zone";

export const factTime: Expansion = {
  tables: {},
  sql: [
    `CREATE FUNCTION public.fact_recorded_at(text) RETURNS ${result} LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$${time}$$`,
    "GRANT EXECUTE ON FUNCTION public.fact_recorded_at(text) TO factory_app",
  ],
  facts: [
    ["routine", "public", "fact_recorded_at", "text", result, time],
    ["grant", "function", "public", "fact_recorded_at", "text", "factory_app", "EXECUTE"],
  ],
};
