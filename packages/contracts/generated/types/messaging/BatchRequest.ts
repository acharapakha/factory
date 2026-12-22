import type { Fence } from "../common/Fence.ts";
import type { Id } from "../common/Id.ts";
import type { LogicalTurn } from "../common/LogicalTurn.ts";

/**
 * The input of messaging.bindBatch.v1: bind the assignment's pending deliveries and any outstanding objective to a reserved logical turn under the current fence.
 */
export interface BatchRequest {
  logicalTurn: LogicalTurn;
  fence: Fence;
  objectiveRef?: Id;
}
