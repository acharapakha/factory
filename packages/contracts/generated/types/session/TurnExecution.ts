import type { Fence } from "../common/Fence.ts";
import type { Id } from "../common/Id.ts";
import type { LogicalTurn } from "../common/LogicalTurn.ts";
import type { RequestIdentity } from "../common/RequestIdentity.ts";

/**
 * The input of session.runTurn.v1 (host): run one reserved turn over a bound batch, by reference only. possiblySeen says whether the batch may already have been shown.
 */
export interface TurnExecution {
  logicalTurn: LogicalTurn;
  fence: Fence;
  batchId: Id;
  objectiveRef: Id;
  /**
   * The bound deliveries in presentation order.
   */
  deliveryIds: Id[];
  possiblySeen: boolean;
  abandonedStagedRequests?: RequestIdentity[];
}
