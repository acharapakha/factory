import type { Expansion } from "../schema.ts";
import { id, key, scoped } from "./scoped.ts";

const invocation = ["run_id", "generation", "logical_turn_seq"];

export const turnUsageBounds: Expansion = {
  tables: {
    turn_usage_bounds: scoped(
      "session",
      {
        run_id: id,
        generation: "bigint",
        logical_turn_seq: "bigint",
      },
      invocation,
      {
        references: { turn_usage: key(...invocation) },
      },
    ),
  },
};
