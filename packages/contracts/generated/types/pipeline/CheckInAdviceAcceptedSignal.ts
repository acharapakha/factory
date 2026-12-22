import type { AssignmentId } from "../common/AssignmentId.ts";
import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * The continuation durably queued the advice for this trigger or refused it.
 */
export interface CheckInAdviceAcceptedSignal {
  projectId: ProjectId;
  triggerId: Id;
  assignmentId: AssignmentId;
  accepted: boolean;
}
