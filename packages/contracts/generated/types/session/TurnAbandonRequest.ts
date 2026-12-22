import type { Fence } from "../common/Fence.ts";
import type { LogicalTurn } from "../common/LogicalTurn.ts";
import type { TurnAbandonEvent } from "../session/TurnAbandonEvent.ts";

/**
 * The input of session.abandonTurn.v1: move a reserved turn to abandoned under the current fence, for the event that ends it. It writes only turns.
 */
export interface TurnAbandonRequest {
  logicalTurn: LogicalTurn;
  fence: Fence;
  event: TurnAbandonEvent;
}
