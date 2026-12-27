import type { Expansion } from "../schema.ts";
import { id, key, scoped } from "./scoped.ts";

const history = (field: string) =>
  scoped("human-desk", { step_id: id, sequence: "bigint", [field]: "jsonb" }, ["step_id", "sequence"], {
    references: { human_steps: key("step_id") },
  });

export const humanSteps: Expansion = {
  tables: {
    human_steps: scoped(
      "human-desk",
      {
        step_id: id,
        item_id: id,
        assignment_id: id,
        owner_key: "digest",
        setup: "jsonb",
        state: id,
        waiter: id,
        revision: "bigint",
        progress: "jsonb",
        outcome: "jsonb",
      },
      ["step_id"],
      { unique: [{ columns: key("item_id") }], nullable: ["progress", "outcome"] },
      ["state", "waiter", "revision", "progress", "outcome"],
    ),
    step_observations: history("observation"),
    step_notices: history("notice"),
  },
};
