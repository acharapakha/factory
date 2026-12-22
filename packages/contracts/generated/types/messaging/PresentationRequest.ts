import type { Fence } from "../common/Fence.ts";
import type { Id } from "../common/Id.ts";
import type { LogicalTurn } from "../common/LogicalTurn.ts";

/**
 * The input of messaging.present.v1: present a bound batch to the reserved turn under the current fence.
 */
export interface PresentationRequest {
  batchId: Id;
  logicalTurn: LogicalTurn;
  fence: Fence;
}
