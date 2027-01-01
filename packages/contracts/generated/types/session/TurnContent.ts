import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { Labels } from "../common/Labels.ts";

/**
 * Text approved for presentation, pinned by TurnExecution.turnContentDigest. Messages correspond to deliveryIds in order. An objective-only turn has an empty list. When present, ticketDigest identifies the ticket request independently of comments and added assignment context.
 */
export interface TurnContent {
  objective: string;
  ticketDigest?: Digest;
  /**
   * A returned writer's objective includes visible owner input and an earlier review objection.
   */
  reviewReturnWithOwnerInput?: true;
  messages: {
    deliveryId: Id;
    body: string;
    labels: Labels;
  }[];
  /**
   * The handoffs of earlier runs for this turn, the oldest first. The host reads their text when it shows them, so one that was removed meanwhile is left out. Of a brief one the agent gets only the deviations, open points and claims to check.
   *
   * @minItems 1
   * @maxItems 20
   */
  handoffs?: {
    handoffId: Id;
    brief: boolean;
  }[];
}
