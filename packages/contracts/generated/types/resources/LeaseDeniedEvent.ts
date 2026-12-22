import type { AssignmentId } from "../common/AssignmentId.ts";
import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * Payload of factory.lease.denied.v1: a lease request was denied due to resource state, wait mode, policy authorization or wait-cycle detection.
 */
export interface LeaseDeniedEvent {
  requestId: Id;
  /**
   * @minItems 1
   */
  resourceIds: Id[];
  itemId: ItemId;
  assignmentId: AssignmentId;
  runId: RunId;
  reasonCode: string;
}
