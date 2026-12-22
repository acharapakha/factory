import type { AssignmentId } from "../common/AssignmentId.ts";
import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * The dispatcher signals one waiting assignment per (stepId, assignmentId) in the project. Start or attach to the same step workflow for every waiter.
 */
export interface HumanStepRequestedSignal {
  projectId: ProjectId;
  stepId: Id;
  assignmentId: AssignmentId;
}
