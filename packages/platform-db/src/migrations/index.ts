import type { Expansion } from "../schema.ts";
import { citations } from "./citations.ts";
import { items } from "./items.ts";
import { platform } from "./platform.ts";
import { settings } from "./settings.ts";
export const migrations: readonly Expansion[] = [platform, settings, items, citations, relay()];

// Relay completion needs only the receipt column of an existing command.
function relay(): Expansion {
  return {
    tables: {},
    sql: ["GRANT UPDATE (receipt) ON public.command_receipts TO factory_app"],
    facts: [["grant", "column", "public", "command_receipts", "receipt", "factory_app", "UPDATE"]],
  };
}
