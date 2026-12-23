import type { Expansion } from "../schema.ts";

// A run records its first move before it is assembled, so the position of that fact says which run began later.
const first = `
begin
 return (select f.position from public.fact_feed f
  where f.project_id=current_setting('app.project_id')::uuid and f.aggregate_kind='run' and f.aggregate_id=$1
  order by f.revision limit 1);
end;`;

export const runOrder: Expansion = {
  tables: {},
  sql: [
    `CREATE FUNCTION public.run_began_at(text) RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$${first}$$`,
    "GRANT EXECUTE ON FUNCTION public.run_began_at(text) TO factory_app",
  ],
  facts: [
    ["routine", "public", "run_began_at", "text", "bigint", first],
    ["grant", "function", "public", "run_began_at", "text", "factory_app", "EXECUTE"],
  ],
};
