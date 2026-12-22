import type { AssignmentId } from "../common/AssignmentId.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * The owning WorkItemWorkflow confirms it started successorRunId for this assignment. The receiving RunWorkflow is the old run named by runId, which must differ from successorRunId. RunWorkflow records the successor ID in any non-final state. It keeps the ID in its own state and applies successor_started only when the run is idle or stopped and cleanup is complete. Until then it admits no new turn and releases no resources. It returns the recorded ID in its superseded outcome. Confirmation of the same old and new run pair is a repeat with no further effect. A conflicting repeat cannot change the confirmed successor. Ignore a late confirmation after the old run has reached a final state. Ignore foreign confirmations from a workflow other than the owning WorkItemWorkflow or for another project, assignment or old run.
 */
export interface SuccessorStartedSignal {
  projectId: ProjectId;
  assignmentId: AssignmentId;
  runId: RunId;
  successorRunId: RunId;
}
