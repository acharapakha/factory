import type { Expansion } from "../schema.ts";
import { attemptFields, execution, turnFields, turnKey } from "./runs.ts";
import { id, scoped } from "./scoped.ts";

export const runConversation: Expansion = {
  tables: {
    run_conversations: scoped(
      "session",
      { ...attemptFields, ...turnFields, decision: id },
      ["run_id", "logical_turn_seq", "generation"],
      {
        references: { turns: turnKey },
        foreignKeys: [{ table: "attempts", columns: execution, target: execution }],
      },
      ["decision"],
    ),
  },
};
