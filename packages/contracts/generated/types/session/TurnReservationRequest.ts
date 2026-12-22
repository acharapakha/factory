import type { AssignmentId } from "../common/AssignmentId.ts";
import type { Digest } from "../common/Digest.ts";
import type { Fence } from "../common/Fence.ts";
import type { LogicalTurn } from "../common/LogicalTurn.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Reserve once per live fence. For adoption lock and verify the exact prior reservation, a new attempt of the same run at a higher generation and the native continuity or sealed completion evidence. Replay the same turn on retry. Never allocate on failed adoption.
 */
export interface TurnReservationRequest {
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
