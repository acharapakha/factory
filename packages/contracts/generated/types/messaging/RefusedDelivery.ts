import type { Id } from "../common/Id.ts";

/**
 * A delivery left out of a batch or a presentation, with the rule that refused it.
 */
export interface RefusedDelivery {
  deliveryId: Id;
  rule: string;
}
