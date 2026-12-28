import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * The project's delivery turn and the order of changes eligible for delivery at one instant. Later approvals, pauses or releases can change the order.
 */
export interface DeliveryOrder {
  projectId: ProjectId;
  /**
   * The recorded claim, even during a pause or cleanup. claimedAt is when the item took the turn. stageId names the step of the work that took it.
   */
  holder:
    | {
        variant: "none";
      }
    | {
        variant: "held";
        itemId: ItemId;
        stageId: Id;
        claimedAt: Instant;
      };
  /**
   * Eligible changes in turn order, first next, excluding the holder. An empty list means no other delivery is queued. The order is undecided if all waiters still need approval or a shipment blocks delivery without a holder.
   */
  next:
    | {
        variant: "undecided";
      }
    | {
        variant: "ordered";
        itemIds: ItemId[];
      };
}
