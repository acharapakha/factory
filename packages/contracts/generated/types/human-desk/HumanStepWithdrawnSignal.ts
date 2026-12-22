import type { AssignmentId } from "../common/AssignmentId.ts";
import type { Id } from "../common/Id.ts";

/**
 * Input to humanDesk.stepWithdrawn.v1: removes one waiting assignment from a human step without cancelling the step while other waiters remain.
 */
export interface HumanStepWithdrawnSignal {
  stepId: Id;
  assignmentId: AssignmentId;
}
