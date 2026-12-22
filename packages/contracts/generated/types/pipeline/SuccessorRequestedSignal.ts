import type { AssignmentId } from "../common/AssignmentId.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * The stopped RunWorkflow requests a successor from its owning WorkItemWorkflow when an authorized resume finds its provider ineligible. Only WorkItemWorkflow starts runs. Sending the request leaves the old run stopped while it waits for session.successorStarted.v1. RunWorkflow keeps the commandKey for the resume in its own state and includes it in the request. Ignore requests from a workflow other than the named run or for a project or assignment the receiver does not own. WorkItemWorkflow starts at most one successor for a run in its project and assignment, even across different command keys. If a start is already in progress, further requests for that run wait for its result. When a successor starts, record its ID and confirm it with session.successorStarted.v1. Send session.successorStarted.v1 again for every repeat request, using the recorded ID even after the assignment has moved on. If there is no recorded successor or start in progress, start one only if the run is still the assignment's current stopped run and the resume still applies.
 */
export interface SuccessorRequestedSignal {
  projectId: ProjectId;
  assignmentId: AssignmentId;
  runId: RunId;
  commandKey: string;
}
