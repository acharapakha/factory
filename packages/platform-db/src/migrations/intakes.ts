import type { Expansion } from "../schema.ts";
import { id, key, scoped } from "./scoped.ts";

export const intakes: Expansion = {
  tables: {
    intakes: scoped(
      "intake",
      {
        intake_id: id,
        connector_id: id,
        source_object_id: id,
        // Null for a start that found the ticket's item still at work. It names that item and starts nothing.
        try_number: "integer",
        item_id: id,
        work_type: id,
        record: "jsonb",
        ticket: "jsonb",
        repository: id,
        base_revision: id,
        received_at: "instant",
      },
      ["intake_id"],
      {
        nullable: ["try_number", "repository", "base_revision"],
        unique: [{ columns: key("connector_id", "source_object_id", "try_number") }],
        indexes: [{ columns: key("item_id") }],
      },
      ["record", "repository", "base_revision"],
    ),
  },
};
