import type { LogicalTurn } from "../common/LogicalTurn.ts";
import type { TurnAbandonEvent } from "../session/TurnAbandonEvent.ts";

/**
 * The result of session.abandonTurn.v1: the turn is abandoned (a replay returns the same answer), or it was already committed, which has no way back.
 */
export type TurnAbandonDisposition =
  | {
      variant: "abandoned";
      logicalTurn: LogicalTurn;
      event: TurnAbandonEvent;
    }
  | {
      variant: "already_committed";
      logicalTurn: LogicalTurn;
    };
