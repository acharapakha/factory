import type { Id } from "../common/Id.ts";
import type { LogicalTurn } from "../common/LogicalTurn.ts";

/**
 * Failures from trusted checks on completed work for the enclosing logical turn. Never derive them from adapter retries or log text. Compare the check ID, normalized failure class and stable target ID across committed turns. Write an empty list when no check reported a failure.
 *
 * @maxItems 32
 */
export type FailureObservations = {
  logicalTurn: LogicalTurn;
  checkId: Id;
  failureClass: string;
  targetId: Id;
  resultRef: Id;
}[];
