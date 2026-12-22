import type { Id } from "../common/Id.ts";
import type { RefusedDelivery } from "../messaging/RefusedDelivery.ts";

/**
 * A stripped objective or delivery was presented after revoking outside access, confirming connections closed and recording the resulting labels. Both objective_only with stripped and presented with objectiveStripped are final for this batch and fence. Use the same batch and only the presented deliveries. If the objective cannot be shown, return nothing_presented even when mail is available. The workflow abandons the turn without invoking the model.
 */
export type PresentationDisposition =
  | {
      variant: "presented";
      batchId: Id;
      /**
       * The presented deliveries in presentation order.
       *
       * @minItems 1
       */
      presentedDeliveryIds: Id[];
      strippedDeliveryIds: Id[];
      objectiveStripped: boolean;
      refused: RefusedDelivery[];
    }
  | {
      variant: "objective_only";
      batchId: Id;
      objectiveRef: Id;
      possiblySeen: boolean;
      stripped: boolean;
      refused: RefusedDelivery[];
    }
  | {
      variant: "nothing_presented";
      batchId: Id;
      refused: RefusedDelivery[];
    };
