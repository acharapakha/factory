import type { Id } from "../common/Id.ts";
import type { LogicalTurn } from "../common/LogicalTurn.ts";

/**
 * Read the committed checkpoint for this logical turn. Never treat a staged request or host assertion as a committed observation.
 */
export interface ReadTurnRequest {
  logicalTurn: LogicalTurn;
  checkpointId: Id;
}
