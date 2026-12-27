import type { Fence } from "../common/Fence.ts";
import type { LogicalTurn } from "../common/LogicalTurn.ts";
import type { TurnAbandonEvent } from "../session/TurnAbandonEvent.ts";

/**
 * The owning workflow names the reservation fence even after a stop or replacement. Control locks the current fence and reservation, checks ownership and the intervening cleanup reason, and replays a stored disposition. A committed turn stays committed.
 */
export interface TurnAbandonRequest {
  logicalTurn: LogicalTurn;
  fence: Fence;
  event: TurnAbandonEvent;
  /**
   * The workflow withheld the invocation or the host confirmed failure before input.
   */
  notLaunched?: boolean;
}
