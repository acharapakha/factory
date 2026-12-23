import type { Expansion } from "../schema.ts";
import { scoped } from "./scoped.ts";

// Reading takes the owner's lock without a row, so a health check writes nothing. The next statement reads afresh.
const lock = `
declare
 p uuid := current_setting('app.project_id')::uuid;
 s public.step_up_store%rowtype;
begin
 perform pg_advisory_xact_lock(hashtextextended('step_up:'||encode($1,'hex'),0));
 select * into s from public.step_up_store where project_id=p and owner_id=$1;
 return jsonb_build_object('mark',coalesce(s.high_water,0),'snapshot',s.snapshot);
end;`;
const save = `
begin
 insert into public.step_up_store as s values(current_setting('app.project_id')::uuid,$1,$2,$3)
 on conflict (project_id,owner_id) do update set high_water=excluded.high_water,snapshot=excluded.snapshot
 where s.high_water<=excluded.high_water;
 return found;
end;`;
// The way out after the clock jumped ahead and came back. No service may call it. It works only while the stored time
// is ahead. It keeps used codes, failures and what is left of a lock, and drops the open challenges.
const rebase = `
declare
 p uuid := current_setting('app.project_id')::uuid;
 at bigint;
begin
 perform pg_advisory_xact_lock(hashtextextended('step_up:'||encode($1,'hex'),0));
 at := floor(extract(epoch from clock_timestamp())*1000)::bigint;
 update public.step_up_store set high_water=at,snapshot=snapshot||jsonb_build_object('pending',jsonb_build_object(),
   'lastWall',at,'lastTick',at,'unlockTick',case when (snapshot->>'unlockTick')::bigint=0 then 0
     else at+greatest((snapshot->>'unlockTick')::bigint-(snapshot->>'lastTick')::bigint,0) end)
 where project_id=p and owner_id=$1 and high_water>at;
 return found;
end;`;

const routine = (name: string, args: string, result: string, body: string) =>
  `CREATE FUNCTION public.${name}(${args}) RETURNS ${result} LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$${body}$$`;

export const stepUp: Expansion = {
  tables: {
    step_up_store: scoped("platform", { owner_id: "digest", high_water: "bigint", snapshot: "jsonb" }, ["owner_id"], {
      scope: "installation",
      rights: [],
    }),
  },
  sql: [
    routine("lock_step_up", "bytea", "jsonb", lock),
    "GRANT EXECUTE ON FUNCTION public.lock_step_up(bytea) TO factory_app",
    routine("save_step_up", "bytea,bigint,jsonb", "boolean", save),
    "GRANT EXECUTE ON FUNCTION public.save_step_up(bytea,bigint,jsonb) TO factory_app",
    routine("rebase_step_up", "bytea", "boolean", rebase),
  ],
  facts: [
    ["routine", "public", "lock_step_up", "bytea", "jsonb", lock],
    ["grant", "function", "public", "lock_step_up", "bytea", "factory_app", "EXECUTE"],
    ["routine", "public", "save_step_up", "bytea, bigint, jsonb", "boolean", save],
    ["grant", "function", "public", "save_step_up", "bytea, bigint, jsonb", "factory_app", "EXECUTE"],
    ["routine", "public", "rebase_step_up", "bytea", "boolean", rebase],
  ],
};
