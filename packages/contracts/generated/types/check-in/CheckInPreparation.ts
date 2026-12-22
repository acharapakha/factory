import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";

/**
 * A prepared occurrence and, when there is an eligible next turn, its single collection offer.
 */
export interface CheckInPreparation {
  triggerId: Id;
  revision: number;
  offer?: {
    offerRef: Id;
    collectUntil: Instant;
  };
}
