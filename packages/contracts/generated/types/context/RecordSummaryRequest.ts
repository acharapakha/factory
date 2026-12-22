import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";
import type { RunOutcome } from "../session/RunOutcome.ts";

/**
 * Input to context.recordSummary.v1: record the session summary for a finished run from its final outcome. The run ID is the retry identity so repeated calls return the same summary.
 */
export interface RecordSummaryRequest {
  projectId: ProjectId;
  runId: RunId;
  outcome: RunOutcome;
}
