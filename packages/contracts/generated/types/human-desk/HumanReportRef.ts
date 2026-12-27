import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Reference to a stored local report. The outcome can prompt a check but cannot prove access.
 */
export interface HumanReportRef {
  projectId: ProjectId;
  stepId: Id;
  reportId: Id;
  outcome: "done" | "failed" | "unsure";
}
