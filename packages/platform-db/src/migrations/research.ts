import type { Expansion } from "../schema.ts";
import { id, key, scoped } from "./scoped.ts";

export const research: Expansion = {
  tables: {
    research_directions: scoped(
      "pipeline",
      { item_id: id, traversal_id: id, result_digest: id, choice: id, command_key: "uuid" },
      ["item_id"],
      {
        references: { items_projection: key("item_id") },
        foreignKeys: [{ table: "command_receipts", columns: key("command_key"), target: key("command_key") }],
      },
    ),
  },
};
