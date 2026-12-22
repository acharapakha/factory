import type { AssignmentId } from "../common/AssignmentId.ts";
import type { VerifiedHumanOutcome } from "../human-desk/VerifiedHumanOutcome.ts";

/**
 * Input to pipeline.humanStepClosed.v1: delivers a human step's verified outcome to one waiting assignment in WorkItemWorkflow.
 */
export interface HumanStepClosedSignal {
  assignmentId: AssignmentId;
  outcome: VerifiedHumanOutcome;
}
