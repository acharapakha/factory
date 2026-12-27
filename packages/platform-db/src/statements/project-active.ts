import { lifecycle } from "../directory.ts";
import { declare } from "./declare.ts";

export const projectStatus = declare<[], { suspended: boolean; revision: string }>(
  "callback",
  "select lifecycle,version from public.projects where id=current_setting('app.project_id')::uuid",
  (row) => ({ suspended: row.lifecycle === lifecycle.suspended, revision: String(row.version) }),
);

/** The authority check holds this row for share until commit. */
export const projectActive = declare<[], boolean>(
  "callback",
  "select lifecycle from public.projects where id=current_setting('app.project_id')::uuid",
  (row) => row.lifecycle === lifecycle.active,
);
