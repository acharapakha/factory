import type { CheckInOccurrence } from "../check-in/CheckInOccurrence.ts";
import type { Id } from "../common/Id.ts";
import type { LogicalTurn } from "../common/LogicalTurn.ts";

/**
 * The committed question message IDs, ordered check-in occurrences and any accepted task result of this checkpoint. Control resolves them from stored facts.
 */
export interface CommittedTurn {
  logicalTurn: LogicalTurn;
  checkpointId: Id;
  askIds: Id[];
  checkIns: CheckInOccurrence[];
  resultRef?: Id;
}
