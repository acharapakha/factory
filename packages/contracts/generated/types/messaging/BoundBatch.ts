import type { Id } from "../common/Id.ts";
import type { LogicalTurn } from "../common/LogicalTurn.ts";

/**
 * The result of messaging.bindBatch.v1: a batch with its ordered delivery IDs and the deliveries refused by a named rule, or an empty inbox (nothing to bind, or everything refused).
 */
export type BoundBatch =
  | {
      variant: "bound";
      batchId: Id;
      logicalTurn: LogicalTurn;
      /**
       * @minItems 1
       */
      deliveryIds: Id[];
      possiblySeen: boolean;
      refused: {
        deliveryId: Id;
        rule: string;
      }[];
    }
  | {
      variant: "empty";
      logicalTurn: LogicalTurn;
      refused: {
        deliveryId: Id;
        rule: string;
      }[];
    };
