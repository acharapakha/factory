import type { Expansion } from "../schema.ts";

// Row security shows a transaction one project. Only the count of the others leaves this function.
// The lock orders grants of all projects on one host. It is the last one that a grant takes.
const body = `
declare
 own text := current_setting('app.project_id');
 other uuid;
 found integer;
 total integer := 0;
begin
 perform pg_advisory_xact_lock(hashtextextended('agents_on_host:'||$1,0));
 for other in select p.id from public.projects p where p.id<>own::uuid loop
  perform set_config('app.project_id',other::text,true);
  select count(*) into found from public.capacity_reservations r
   join public.capacity_pools p using(project_id,pool_id)
   join public.run_fences f using(project_id,run_id)
   where p.host_id=$1 and r.reservation_id is not null and r.released_at is null
     and f.run_state->>'tag' not in ('completed','failed','superseded','cancelled');
  total := total+found;
 end loop;
 perform set_config('app.project_id',own,true);
 return total;
end;`;

export const sharedPlaces: Expansion = {
  tables: {},
  sql: [
    `CREATE FUNCTION public.agents_of_others(text) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$${body}$$`,
    "GRANT EXECUTE ON FUNCTION public.agents_of_others(text) TO factory_app",
  ],
  facts: [
    ["routine", "public", "agents_of_others", "text", "integer", body],
    ["grant", "function", "public", "agents_of_others", "text", "factory_app", "EXECUTE"],
  ],
};
