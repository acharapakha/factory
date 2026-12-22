import type { AssignmentId } from "../common/AssignmentId.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * The stopped RunWorkflow requests a successor from its owning WorkItemWorkflow when an authorized resume finds its provider ineligible. Only WorkItemWorkflow starts runs. Sending the request leaves the old run stopped while it waits for session.successorStarted.v1. The scoped commandKey names the resume. A repeat for the same project, assignment, run and commandKey is the same request and cannot start another run. A different commandKey names a different resume. Ignore late requests when the run is no longer the assignment's current stopped run or the resume is no longer applicable. Ignore foreign requests from a workflow other than the named run or for a project or assignment the receiver does not own.
 */
export interface SuccessorRequestedSignal {
  projectId: ProjectId;
  assignmentId: AssignmentId;
  runId: RunId;
  commandKey: string;
}
