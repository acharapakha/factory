import type { AssignmentId } from "../common/AssignmentId.ts";
import type { Fence } from "../common/Fence.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * The input of session.reserveTurn.v1: reserve the next logical turn of an assignment under the current fence.
 */
export interface TurnReservationRequest {
  projectId: ProjectId;
  assignmentId: AssignmentId;
  fence: Fence;
}
