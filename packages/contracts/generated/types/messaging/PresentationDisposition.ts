import type { Id } from "../common/Id.ts";
import type { RefusedDelivery } from "../messaging/RefusedDelivery.ts";

/**
 * The result of messaging.present.v1: the deliveries presented and those stripped before presentation, or nothing presented, with the deliveries refused by a named rule.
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
    }
  | {
      variant: "nothing_presented";
      batchId: Id;
      refused: RefusedDelivery[];
    };
