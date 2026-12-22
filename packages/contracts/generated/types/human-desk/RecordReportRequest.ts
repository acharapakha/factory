import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Persist the workflow judgment for a stored report of this project and step under the step row lock. An accepted report starts verification. A report received while checking remains evidence without restarting verification. Retry by reportId and refuse a different judgment. Only the report route and recordStep mark late reports.
 */
export interface RecordReportRequest {
  projectId: ProjectId;
  stepId: Id;
  reportId: Id;
  disposition: "accepted" | "report_while_checking";
}
