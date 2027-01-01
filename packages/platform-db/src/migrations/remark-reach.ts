import type { Expansion } from "../schema.ts";
import { id, key, scoped } from "./scoped.ts";

// Acknowledgement is independent of taking a remark out of the mailbox at checkpoint.
export const remarkReach: Expansion = {
  tables: {
    reached_remarks: scoped("messaging", { citation_id: id, run_id: id }, ["citation_id"], {
      references: { owner_remarks: key("citation_id"), runs: key("run_id") },
    }),
  },
};
