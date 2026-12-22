import type { AssignmentId } from "../common/AssignmentId.ts";
import type { Id } from "../common/Id.ts";

/**
 * Input to pipeline.humanStepRequested.v1: tells WorkItemWorkflow that an assignment is waiting on a human step so it can start or attach to the step workflow.
 */
export interface HumanStepRequestedSignal {
  stepId: Id;
  assignmentId: AssignmentId;
}
