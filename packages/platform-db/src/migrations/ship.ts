import type { Expansion } from "../schema.ts";
import { id, key, scoped } from "./scoped.ts";

export const ship: Expansion = {
  tables: {
    ship_records: scoped("ship", { kind: id, record_id: id, subject_id: id, body: "jsonb" }, ["kind", "record_id"], {
      nullable: ["subject_id"],
      indexes: [{ columns: key("kind", "subject_id") }],
    }),
  },
};
