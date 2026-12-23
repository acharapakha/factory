import type { Expansion } from "../schema.ts";

// The run's last state and the end of its tokens belong to one transaction.
const end = `
begin
 update public.run_tokens set revoked_at=clock_timestamp()
  where bound_project_id=current_setting('app.project_id')::uuid and run_id=$1 and revoked_at is null;
end;`;

export const runEnd: Expansion = {
  tables: {},
  sql: [
    `CREATE FUNCTION public.end_run_tokens(text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$${end}$$`,
    "GRANT EXECUTE ON FUNCTION public.end_run_tokens(text) TO factory_app",
  ],
  facts: [
    ["routine", "public", "end_run_tokens", "text", "void", end],
    ["grant", "function", "public", "end_run_tokens", "text", "factory_app", "EXECUTE"],
  ],
};
