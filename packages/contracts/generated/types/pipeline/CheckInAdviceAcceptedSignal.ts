import type { AssignmentId } from "../common/AssignmentId.ts";
import type { Id } from "../common/Id.ts";

/**
 * The continuation durably queued the advice for this trigger or refused it.
 */
export interface CheckInAdviceAcceptedSignal {
  triggerId: Id;
  assignmentId: AssignmentId;
  accepted: boolean;
}
