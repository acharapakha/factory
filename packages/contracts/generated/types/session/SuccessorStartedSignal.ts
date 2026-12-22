import type { AssignmentId } from "../common/AssignmentId.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * The owning WorkItemWorkflow confirms it started successorRunId for this assignment. The receiving RunWorkflow is the old run named by runId, which must differ from successorRunId. In idle, stopping or stopped it applies successor_started, finishes any pending cleanup and returns the successorRunId in its superseded outcome. Confirmation of the same old and new run pair is a repeat with no further effect. A conflicting repeat cannot change the confirmed successor. Ignore a late confirmation after the old run has reached a final state. Ignore foreign confirmations from a workflow other than the owning WorkItemWorkflow or for another project, assignment or old run.
 */
export interface SuccessorStartedSignal {
  projectId: ProjectId;
  assignmentId: AssignmentId;
  runId: RunId;
  successorRunId: RunId;
}
