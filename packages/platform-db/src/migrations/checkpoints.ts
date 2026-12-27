import type { Expansion } from "../schema.ts";
import { turnFields, turnKey } from "./runs.ts";
import { id, key, scoped } from "./scoped.ts";

export const checkpoints: Expansion = {
  tables: {
    agent_checkpoints: scoped(
      "session",
      { run_id: id, ...turnFields, number: "integer", step: "jsonb", recorded_at: "instant" },
      ["run_id", "number"],
      {
        references: { turns: turnKey },
        foreignKeys: [
          { table: "runs", columns: key("run_id", "assignment_id"), target: key("run_id", "assignment_id") },
        ],
        checks: ["(number >= 1)", "(number <= 40)"],
      },
    ),
  },
};
