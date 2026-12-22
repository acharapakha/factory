import type { AssignmentId } from "../common/AssignmentId.ts";
import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Input to humanDesk.stepWithdrawn.v1 and humanDesk.withdrawWaiter.v1. Within the project, (stepId, assignmentId) identifies one wait. Verify the requesting item's cancellation and its stored assignment before ending that wait under the step row lock shared with joins and close. A retry returns the first result even if the remaining waiters have since changed.
 */
export interface HumanStepWithdrawnSignal {
  projectId: ProjectId;
  stepId: Id;
  assignmentId: AssignmentId;
}
