import type { AssignmentId } from "../common/AssignmentId.ts";
import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";

/**
 * The item's disposition of one check-in gate for an assignment. The trigger identifies any attached advice.
 */
export type CheckInGateSignal =
  | {
      variant: "offer";
      assignmentId: AssignmentId;
      triggerId: Id;
      offerRef: Id;
      collectUntil: Instant;
    }
  | {
      variant: "release";
      assignmentId: AssignmentId;
      triggerId: Id;
      advice?: {
        switchApproach: boolean;
      };
    }
  | {
      variant: "withdraw";
      assignmentId: AssignmentId;
      triggerId: Id;
    };
