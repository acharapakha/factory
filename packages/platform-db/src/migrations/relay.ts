import type { Expansion } from "../schema.ts";

const args = "uuid, text, jsonb";
const body = `
declare saved jsonb;
begin
  update public.command_receipts
    set receipt = receipt || jsonb_build_object('disposition', $2,
      case when $2 = 'applied' then 'resultingRef' else 'decline' end, $3)
    where project_id = current_setting('app.project_id')::uuid and command_key = $1
      and receipt->>'disposition' = 'accepted'
      and $2 in ('applied', 'declined') and jsonb_typeof($3) = 'object'
    returning receipt into saved;
  return saved;
end;`;

export const relay: Expansion = {
  tables: {},
  sql: [
    `CREATE FUNCTION public.settle_receipt(${args}) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$${body}$$`,
    `GRANT EXECUTE ON FUNCTION public.settle_receipt(${args}) TO factory_app`,
  ],
  facts: [
    ["routine", "public", "settle_receipt", args, "jsonb", body],
    ["grant", "function", "public", "settle_receipt", args, "factory_app", "EXECUTE"],
  ],
};
