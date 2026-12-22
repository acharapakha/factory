import type { LogicalTurn } from "../common/LogicalTurn.ts";

/**
 * The result of session.abandonTurn.v1: the turn is abandoned (a replay returns the same answer), or it was already committed, which has no way back.
 */
export type TurnAbandonDisposition =
  | {
      variant: "abandoned";
      logicalTurn: LogicalTurn;
      event: "nothing_presented" | "fresh_rehydration" | "failover_fresh_session" | "stop_or_cancel";
    }
  | {
      variant: "already_committed";
      logicalTurn: LogicalTurn;
    };
