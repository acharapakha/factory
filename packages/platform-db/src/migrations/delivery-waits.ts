import type { Expansion } from "../schema.ts";
import { id, key, scoped } from "./scoped.ts";

// The turn and its wait are written together, so check the claim after both. This covers the first wait of a stage. The
// catalogue has no triggers for updates, so for later ones the statement that begins a wait has to take the claim away.
const body = `
begin
 if not exists(select from public.stage_turns
   where (project_id,item_id,traversal_id)=(new.project_id,new.item_id,new.traversal_id)
     and kind='delivery' and claim_id is null)
 then raise exception 'invalid delivery wait'; end if;
 return null;
end;`;

export const deliveryWaits: Expansion = {
  tables: {
    delivery_waits: scoped(
      "pipeline",
      { item_id: id, traversal_id: id, waiting_at: "instant", requested_at: "instant" },
      ["item_id", "traversal_id"],
      {
        references: { stage_turns: key("item_id", "traversal_id") },
        nullable: ["waiting_at", "requested_at"],
        checks: ["((requested_at IS NULL) OR (waiting_at IS NOT NULL))"],
      },
      ["waiting_at", "requested_at"],
    ),
  },
  sql: [
    `CREATE FUNCTION public.check_delivery_wait() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$${body}$$`,
    "CREATE CONSTRAINT TRIGGER check_delivery_wait AFTER INSERT ON public.delivery_waits DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.check_delivery_wait()",
  ],
  facts: [
    ["routine", "public", "check_delivery_wait", "", "trigger", body],
    ["trigger", "delivery_waits", "check_delivery_wait", "check_delivery_wait"],
  ],
};
