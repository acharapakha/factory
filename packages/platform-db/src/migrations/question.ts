import type { Expansion } from "../schema.ts";

// Only a reserved turn or its open wait needs the proposal. Abandoned proposals stay sealed.
const args = "text";
const body = `
begin
 return (select a.proposal from public.asks a
 join public.turns t using(project_id,assignment_id,logical_turn_seq,run_id)
 where a.project_id=current_setting('app.project_id')::uuid and a.ask_id=$1
 and ((a.message_id is null and t.reserved) or a.open));
end;`;
export const question: Expansion = {
  tables: {},
  sql: [
    `CREATE FUNCTION public.staged_question(${args}) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$${body}$$`,
    `GRANT EXECUTE ON FUNCTION public.staged_question(${args}) TO factory_app`,
  ],
  facts: [
    ["routine", "public", "staged_question", args, "jsonb", body],
    ["grant", "function", "public", "staged_question", args, "factory_app", "EXECUTE"],
  ],
};
