import type { Instant } from "../common/Instant.ts";
import type { ProjectName } from "../projects/ProjectName.ts";

/**
 * The status of the accepted request, also visible on the instance project list.
 */
export interface RequestProjectResult {
  requestId: string;
  name: ProjectName;
  state: "checking" | "setting_up" | "starting" | "ready" | "down" | "refused" | (string & {});
  since: Instant;
  internet?: "open" | "listed";
}
