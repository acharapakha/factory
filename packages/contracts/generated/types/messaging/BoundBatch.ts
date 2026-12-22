import type { Id } from "../common/Id.ts";
import type { LogicalTurn } from "../common/LogicalTurn.ts";
import type { RefusedDelivery } from "../messaging/RefusedDelivery.ts";

/**
 * The result of messaging.bindBatch.v1: an authorized objective with or without ordered delivery IDs, or no safe input to bind. Each disposition names the deliveries refused by a rule.
 */
export type BoundBatch =
  | {
      variant: "bound";
      batchId: Id;
      logicalTurn: LogicalTurn;
      objectiveRef: Id;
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
      variant: "objective_only";
      batchId: Id;
      logicalTurn: LogicalTurn;
      objectiveRef: Id;
      possiblySeen: boolean;
      refused: RefusedDelivery[];
    }
  | {
      variant: "empty";
      logicalTurn: LogicalTurn;
      refused: RefusedDelivery[];
    };
