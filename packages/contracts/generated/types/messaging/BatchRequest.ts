import type { Fence } from "../common/Fence.ts";
import type { Id } from "../common/Id.ts";
import type { LogicalTurn } from "../common/LogicalTurn.ts";

/**
 * Verify the live reservation before replay. Reject a superseded fence. Key the first binding by fence with replacesBatchId absent. On native adoption under a newer fence retain the turn, its bound batch, objective and ordered membership. Only after a stripped objective may the workflow name that batch in replacesBatchId. Verify the stored stripping decision for this turn and fence, then bind a new batch with a distinct ID or return empty without safe input. For each fence and replacesBatchId pair, replay the first answer on identical retries, including empty. Changed input for that key conflicts.
 */
export interface BatchRequest {
  logicalTurn: LogicalTurn;
  fence: Fence;
  replacesBatchId?: Id;
  objectiveRef?: Id;
}
