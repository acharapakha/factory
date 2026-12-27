import type { Expansion } from "../schema.ts";
import { id, key, scoped } from "./scoped.ts";

export const reproductions: Expansion = {
  tables: {
    untrusted_reproductions: scoped(
      "pipeline",
      { item_id: id, traversal_id: id, report: "jsonb" },
      ["item_id", "traversal_id"],
      { references: { items_projection: key("item_id") } },
    ),
  },
};
