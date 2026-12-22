import type { Id } from "../common/Id.ts";
import type { RefusedDelivery } from "../messaging/RefusedDelivery.ts";

/**
 * Strip flags record confirmed revocation. Withhold stripped objective content and retain its opaque ID on the batch. To rebind, pass this batch ID as replacesBatchId. Return nothing_presented if no safe objective remains. Never invoke the model without safe input.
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
