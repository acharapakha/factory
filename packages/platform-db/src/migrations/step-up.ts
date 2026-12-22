import type { Expansion } from "../schema.ts";
import { scoped } from "./scoped.ts";

// A fresh reading is needed after a waiter acquires the owner row.
const lock = `
declare
 p uuid := current_setting('app.project_id')::uuid;
 s public.step_up_store%rowtype;
begin
 insert into public.step_up_store values(p,$1,0,null) on conflict do nothing;
 select * into strict s from public.step_up_store where project_id=p and owner_id=$1 for update;
 return jsonb_build_object('mark',s.high_water,'snapshot',s.snapshot);
end;`;
const save = `
begin
 update public.step_up_store set high_water=$2,snapshot=$3
 where project_id=current_setting('app.project_id')::uuid and owner_id=$1 and high_water <= $2;
 return found;
end;`;

export const stepUp: Expansion = {
  tables: {
    step_up_store: scoped("platform", { owner_id: "digest", high_water: "bigint", snapshot: "jsonb" }, ["owner_id"], {
      scope: "installation",
      nullable: ["snapshot"],
      rights: [],
    }),
  },
  sql: [
    `CREATE FUNCTION public.lock_step_up(bytea) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$${lock}$$`,
    "GRANT EXECUTE ON FUNCTION public.lock_step_up(bytea) TO factory_app",
    `CREATE FUNCTION public.save_step_up(bytea,bigint,jsonb) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$${save}$$`,
    "GRANT EXECUTE ON FUNCTION public.save_step_up(bytea,bigint,jsonb) TO factory_app",
  ],
  facts: [
    ["routine", "public", "lock_step_up", "bytea", "jsonb", lock],
    ["grant", "function", "public", "lock_step_up", "bytea", "factory_app", "EXECUTE"],
    ["routine", "public", "save_step_up", "bytea, bigint, jsonb", "boolean", save],
    ["grant", "function", "public", "save_step_up", "bytea, bigint, jsonb", "factory_app", "EXECUTE"],
  ],
};
