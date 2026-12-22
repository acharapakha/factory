import type { Id } from "../common/Id.ts";

/**
 * The result of messaging.present.v1: the deliveries presented and those stripped before presentation, or nothing presented, with the deliveries refused by a named rule.
 */
export type PresentationDisposition =
  | {
      variant: "presented";
      batchId: Id;
      /**
       * @minItems 1
       */
      presentedDeliveryIds: Id[];
      strippedDeliveryIds: Id[];
    }
  | {
      variant: "nothing_presented";
      batchId: Id;
      refused: {
        deliveryId: Id;
        rule: string;
      }[];
    };
