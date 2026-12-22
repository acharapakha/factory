import type { AssignmentId } from "../common/AssignmentId.ts";
import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Input to humanDesk.stepWithdrawn.v1 and humanDesk.withdrawWaiter.v1. Within the project, (stepId, assignmentId) identifies one wait. Under the step row lock shared with joins and close, verify that the assignment waits on this step and that the assignment or its item was cancelled before ending the wait. A retry returns the first result even if the remaining waiters have since changed.
 */
export interface HumanStepWithdrawnSignal {
  projectId: ProjectId;
  stepId: Id;
  assignmentId: AssignmentId;
}
