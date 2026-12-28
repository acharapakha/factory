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
   * The change that holds the turn, even during a pause or cleanup. A running change that lost its approval, or needs a new one after using it, no longer holds it once everything it sent is settled. claimedAt is when the item took the turn. stageId names the step of the work that took it.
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
   * Changes that can take the turn, first next, without the holder. Changes that are paused or still need approval are left out. An empty list means that no change is waiting that could take it now. The order is undecided if all waiters still need approval or a shipment blocks delivery without a holder.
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
