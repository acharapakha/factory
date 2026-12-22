import type { Id } from "../common/Id.ts";
import type { LogicalTurn } from "../common/LogicalTurn.ts";
import type { TurnAbandonEvent } from "../session/TurnAbandonEvent.ts";

/**
 * The result of session.abandonTurn.v1. A replay returns the same disposition. If the turn was already committed, checkpointId names its stored checkpoint so session.readTurn.v1 can read it with logicalTurn.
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
      checkpointId: Id;
    };
