import type { Expansion } from "../schema.ts";
import { id, key, scoped } from "./scoped.ts";

/** What each attempt at a turn used, as its program reported it. An attempt that is made again uses tokens again. */
export const turnUsage: Expansion = {
  tables: {
    turn_usage: scoped(
      "session",
      {
        run_id: id,
        generation: "bigint",
        logical_turn_seq: "bigint",
        new_input_tokens: "bigint",
        cached_input_tokens: "bigint",
        output_tokens: "bigint",
      },
      ["run_id", "generation", "logical_turn_seq"],
      {
        references: { attempts: key("run_id", "generation") },
        checks: ["(new_input_tokens >= 0)", "(cached_input_tokens >= 0)", "(output_tokens >= 0)"],
      },
    ),
  },
};
