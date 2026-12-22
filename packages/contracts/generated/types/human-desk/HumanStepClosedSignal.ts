import type { AssignmentId } from "../common/AssignmentId.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { VerifiedHumanOutcome } from "../human-desk/VerifiedHumanOutcome.ts";

/**
 * The dispatcher delivers the committed outcome once per (outcome.stepId, assignmentId) in the project. A withdrawn assignment already has its ending and receives no closing signal.
 */
export interface HumanStepClosedSignal {
  projectId: ProjectId;
  assignmentId: AssignmentId;
  outcome: VerifiedHumanOutcome;
}
