import type { Id } from "../common/Id.ts";
import type { RefusedDelivery } from "../messaging/RefusedDelivery.ts";

/**
 * The result of messaging.present.v1: the deliveries presented and those stripped before presentation, an objective alone, or nothing presented. Strip flags record confirmed revocation. When the objective is stripped, withhold its content and retain its opaque ID on the bound batch. The workflow rebinds when no safe objective remains.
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
