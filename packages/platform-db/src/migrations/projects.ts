import type { Expansion } from "../schema.ts";
import { id, scoped } from "./scoped.ts";

const columns = {
  setup: "jsonb",
  setup_digest: "digest",
  failed_step: id,
  snapshot: "jsonb",
  owner_layer: "jsonb",
  updated_at: "instant",
};

// Services only read what the operator set up. The operator's login owns the table, so it needs no grant.
export const projects: Expansion = {
  tables: {
    project_setups: scoped("projects", columns, [], {
      nullable: ["failed_step", "snapshot", "owner_layer"],
      rights: [{ feature: "projects", select: ["project_id", ...Object.keys(columns)] }],
    }),
  },
};
