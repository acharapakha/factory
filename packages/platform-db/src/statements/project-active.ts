import { lifecycle } from "../directory.ts";
import { declare } from "./declare.ts";

/** The authority check holds this row for share until commit. */
export const projectActive = declare<[], boolean>(
  "callback",
  "select lifecycle from public.projects where id=current_setting('app.project_id')::uuid",
  (row) => row.lifecycle === lifecycle.active,
);
