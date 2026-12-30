import type { Expansion } from "../schema.ts";

// A run that is shown a waiting remark takes it over from the run that it was given to.
const taken = ["run_id", "assignment_id"];

export const remarkHandover: Expansion = {
  tables: {},
  sql: [`GRANT UPDATE (${taken.join(", ")}) ON public.owner_remarks TO factory_app`],
  facts: taken.map((column) => ["grant", "column", "public", "owner_remarks", column, "factory_app", "UPDATE"]),
};
