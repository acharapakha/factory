import type { Expansion } from "../schema.ts";
import { id, key, scoped } from "./scoped.ts";

export const suggestions: Expansion = {
  tables: {
    suggestion_answers: scoped(
      "pipeline",
      { item_id: id, number: "integer", result_digest: id, choice: id, command_key: "uuid" },
      ["item_id", "number"],
      {
        checks: [
          "((number >= 1) AND (number <= 3))",
          "((choice)::text = ANY (ARRAY['accept'::text, 'decline'::text]))",
        ],
        references: { items_projection: key("item_id") },
        foreignKeys: [{ table: "command_receipts", columns: key("command_key"), target: key("command_key") }],
      },
    ),
  },
};
