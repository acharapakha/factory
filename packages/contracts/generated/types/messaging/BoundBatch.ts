import type { Id } from "../common/Id.ts";
import type { LogicalTurn } from "../common/LogicalTurn.ts";
import type { RefusedDelivery } from "../messaging/RefusedDelivery.ts";

/**
 * The result of messaging.bindBatch.v1: a batch with its ordered delivery IDs and the deliveries refused by a named rule, or an empty inbox (nothing to bind, or everything refused).
 */
export type BoundBatch =
  | {
      variant: "bound";
      batchId: Id;
      logicalTurn: LogicalTurn;
      /**
       * The bound deliveries in presentation order.
       *
       * @minItems 1
       */
      deliveryIds: Id[];
      possiblySeen: boolean;
      refused: RefusedDelivery[];
    }
  | {
      variant: "empty";
      logicalTurn: LogicalTurn;
      refused: RefusedDelivery[];
    };
