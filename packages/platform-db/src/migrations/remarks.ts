import type { Expansion } from "../schema.ts";
import { turnFields, turnKey } from "./runs.ts";
import { id, key, scoped } from "./scoped.ts";

// A remark is received exactly when the turn whose objective quotes it commits.
export const remarks: Expansion = {
  tables: {
    owner_remarks: scoped(
      "messaging",
      { citation_id: id, item_id: id, sequence: "bigint", run_id: id, ...turnFields },
      ["citation_id"],
      {
        nullable: ["logical_turn_seq"],
        checks: ["(sequence > 0)"],
        unique: [{ columns: key("item_id", "sequence") }],
        foreignKeys: [
          { table: "runs", columns: key("run_id", "assignment_id"), target: key("run_id", "assignment_id") },
        ],
        references: {
          items_projection: key("item_id"),
          citations: key("citation_id"),
          turns: turnKey,
        },
      },
      ["logical_turn_seq"],
    ),
  },
};
