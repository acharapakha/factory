import type { Fence } from "../common/Fence.ts";
import type { Id } from "../common/Id.ts";
import type { LogicalTurn } from "../common/LogicalTurn.ts";

/**
 * Verify the live reservation before replay. Reject a superseded fence. For each logical turn and fence, replay the first binding on identical retries, including empty. Changed input for that pair conflicts. On native adoption under a newer fence retain the turn, batch ID, objective and ordered membership. A new turn gets its own binding and a distinct batch ID if nonempty.
 */
export interface BatchRequest {
  logicalTurn: LogicalTurn;
  fence: Fence;
  objectiveRef?: Id;
}
