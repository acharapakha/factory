import type { Id } from "../common/Id.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * The result of messaging.redirect.v1: the delivery was redirected along a successor chain, held, or bounced with a notice to its sender.
 */
export type DeliveryDisposition =
  | {
      variant: "redirected";
      deliveryId: Id;
      successorDeliveryId: Id;
      resolvedRunId: RunId;
      /**
       * The runs the delivery passed through, oldest first.
       *
       * @minItems 1
       */
      successorChain: RunId[];
    }
  | {
      variant: "held";
      deliveryId: Id;
    }
  | {
      variant: "bounced";
      deliveryId: Id;
      noticeMessageId: Id;
    };
