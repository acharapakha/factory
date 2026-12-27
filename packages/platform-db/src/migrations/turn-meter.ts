import type { Expansion } from "../schema.ts";
import { attemptFields, execution } from "./runs.ts";
import { id, key, scoped } from "./scoped.ts";

const invocation = ["run_id", "generation", "logical_turn_seq"];
const snapshot = key("snapshot_id");

export const turnMeter: Expansion = {
  tables: {
    turn_meter: scoped(
      "session",
      {
        ...attemptFields,
        logical_turn_seq: "bigint",
        snapshot_id: id,
        decided_at: "instant",
        decision: id,
        // A proven stop before launch leaves the original admission decision intact.
        not_launched: "boolean",
      },
      invocation,
      {
        nullable: ["not_launched"],
        foreignKeys: [
          { table: "attempts", columns: execution, target: execution },
          { table: "settings_snapshots", columns: snapshot, target: snapshot },
        ],
        checks: [
          "((decision)::text = ANY (ARRAY['allow'::text, 'spend_limit'::text, 'spend_unknown'::text]))",
          "((NOT not_launched) OR ((decision)::text = 'allow'::text))",
        ],
      },
      ["not_launched"],
    ),
    turn_usage_detail: scoped(
      "session",
      {
        run_id: id,
        generation: "bigint",
        logical_turn_seq: "bigint",
        cache_write_tokens: "bigint",
        received_at: "instant",
      },
      invocation,
      {
        nullable: ["cache_write_tokens"],
        references: { turn_usage: key(...invocation) },
        checks: ["(cache_write_tokens >= 0)"],
      },
    ),
  },
};
