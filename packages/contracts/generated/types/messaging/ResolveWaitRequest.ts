import type { AssignmentId } from "../common/AssignmentId.ts";
import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Read or resolve a wait against committed facts. Cancel requires a stored authorization or failed admission. The question message ID is the ask's identity. An observation's notAfter moves the end of an owner's wait to an earlier instant, never to a later one.
 */
export interface ResolveWaitRequest {
  projectId: ProjectId;
  itemId: ItemId;
  assignmentId: AssignmentId;
  questionMessageId: Id;
  operation:
    | {
        variant: "observe";
        notAfter?: Instant;
      }
    | {
        variant: "deadline";
      }
    | {
        variant: "cancel";
      }
    | {
        variant: "spawn_resolved";
        ladderStep: 0 | 1 | 2 | 3;
        decisionRef: Id;
        assignmentId?: AssignmentId;
      };
}
