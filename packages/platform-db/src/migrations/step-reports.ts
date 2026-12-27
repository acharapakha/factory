import type { Expansion } from "../schema.ts";
import { id, key, scoped } from "./scoped.ts";

export const stepReports: Expansion = {
  tables: {
    step_reports: scoped(
      "human-desk",
      {
        step_id: id,
        report_id: id,
        revision: "bigint",
        outcome: id,
        received_at: "instant",
        disposition: id,
        sequence: "bigint",
      },
      ["report_id"],
      {
        references: { human_steps: key("step_id") },
        nullable: ["sequence"],
        unique: [{ columns: key("step_id", "revision") }, { columns: key("step_id", "sequence") }],
      },
      ["disposition", "sequence"],
    ),
  },
};
