import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Under the step row lock, store the proposed disposition on the first judgment of a report. For a repeated reportId in the same project and step, return the stored disposition and reportSeq, regardless of the proposed disposition. Return IDEMPOTENCY_CONFLICT only if the reportId belongs to another project or step. Only the report route and recordStep mark late reports.
 */
export interface RecordReportRequest {
  projectId: ProjectId;
  stepId: Id;
  reportId: Id;
  disposition: "accepted" | "report_while_checking";
}
