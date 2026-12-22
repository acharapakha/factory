import type { AssignmentId } from "../common/AssignmentId.ts";
import type { Digest } from "../common/Digest.ts";
import type { Fence } from "../common/Fence.ts";
import type { Id } from "../common/Id.ts";
import type { LogicalTurn } from "../common/LogicalTurn.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * RunWorkflow supplies a fresh requestId for each reservation or adoption. Replay the same turn for an identical retry in this project. Changed input for that ID conflicts. A new request never returns an abandoned turn, even under the same live fence. For adoption lock and verify the exact prior reservation, a new attempt of the same run at a higher generation and the native continuity or sealed completion evidence. Never allocate on failed adoption.
 */
export interface TurnReservationRequest {
  requestId: Id;
  projectId: ProjectId;
  assignmentId: AssignmentId;
  fence: Fence;
  adoption?:
    | {
        variant: "adopt_native_resume";
        turn: LogicalTurn;
        priorFence: Fence;
      }
    | {
        variant: "adopt_completed_journal";
        turn: LogicalTurn;
        priorFence: Fence;
        journalDigest: Digest;
      };
}
