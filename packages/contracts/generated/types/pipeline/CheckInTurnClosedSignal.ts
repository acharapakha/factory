import type { Id } from "../common/Id.ts";
import type { LogicalTurn } from "../common/LogicalTurn.ts";

/**
 * The designated collection turn closed by commit or abandonment.
 */
export interface CheckInTurnClosedSignal {
  triggerId: Id;
  logicalTurn: LogicalTurn;
}
