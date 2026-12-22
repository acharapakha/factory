import type { Id } from "../common/Id.ts";
import type { Labels } from "../common/Labels.ts";

/**
 * Text approved for presentation, pinned by TurnExecution.turnContentDigest. Messages correspond to deliveryIds in order. An objective-only turn has an empty list.
 */
export interface TurnContent {
  objective: string;
  messages: {
    deliveryId: Id;
    body: string;
    labels: Labels;
  }[];
}
