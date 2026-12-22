import type { Fence } from "../common/Fence.ts";
import type { Id } from "../common/Id.ts";
import type { LogicalTurn } from "../common/LogicalTurn.ts";

/**
 * Verify the live reservation and batch before replay. Reject a superseded fence. For the same fence and batch ID, replay the first answer on an identical retry. Changed input for that key conflicts. On native adoption under a newer fence, present the same batch for the same turn after rechecking live policy and egress for every candidate. Apply the same checks to a replacement batch. A stored answer grants no access. Recheck disclosure at release, including on replay.
 */
export interface PresentationRequest {
  batchId: Id;
  logicalTurn: LogicalTurn;
  fence: Fence;
}
