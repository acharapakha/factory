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
  /**
   * The handoffs of earlier runs for this turn, the oldest first. The host reads their text when it shows them, so one that was removed meanwhile is left out. Of a brief one the agent gets the reasons only when it asks for them after its own judgment.
   *
   * @minItems 1
   * @maxItems 20
   */
  handoffs?: {
    handoffId: Id;
    brief: boolean;
  }[];
}
