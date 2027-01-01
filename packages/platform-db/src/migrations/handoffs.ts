import type { Expansion } from "../schema.ts";
import { id, key, scoped } from "./scoped.ts";

// log_refs is the place for references to two later logs. Nothing records them yet.
export const handoffs: Expansion = {
  tables: {
    handoffs: scoped(
      "session",
      {
        handoff_id: id,
        format: "integer",
        item_id: id,
        run_id: id,
        attempt_id: id,
        program_start: id,
        author: id,
        role: id,
        type_of_work: id,
        result: id,
        smooth: id,
        claims: "jsonb",
        labels: "jsonb",
        facts: "jsonb",
        revision: id,
        replaces: id,
        log_refs: "jsonb",
        recorded_at: "instant",
        removed_by: "uuid",
      },
      ["handoff_id"],
      {
        nullable: [
          "run_id",
          "attempt_id",
          "program_start",
          "claims",
          "labels",
          "facts",
          "revision",
          "replaces",
          "log_refs",
          "removed_by",
        ],
        // A ticket can be asked about before its item is stored, so nothing refers to that table.
        foreignKeys: [
          { table: "runs", columns: key("run_id"), target: key("run_id") },
          { table: "command_receipts", columns: key("removed_by"), target: key("command_key") },
        ],
        unique: [{ columns: key("replaces") }],
        indexes: [{ columns: key("item_id") }, { columns: key("run_id") }, { columns: key("recorded_at") }],
      },
      ["claims", "removed_by"],
    ),
  },
};
