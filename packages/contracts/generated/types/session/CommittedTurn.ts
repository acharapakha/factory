import type { CheckInOccurrence } from "../check-in/CheckInOccurrence.ts";
import type { Id } from "../common/Id.ts";
import type { LogicalTurn } from "../common/LogicalTurn.ts";
import type { FailureObservations } from "../session/FailureObservations.ts";

/**
 * The committed question message IDs, ordered check-in occurrences and any accepted task result of this checkpoint. Control resolves them from stored facts and preserves the completed turn's failureObservations so the workflow can count repeated failures after commit.
 */
export interface CommittedTurn {
  logicalTurn: LogicalTurn;
  checkpointId: Id;
  askIds: Id[];
  checkIns: CheckInOccurrence[];
  failureObservations: FailureObservations;
  resultRef?: Id;
}
