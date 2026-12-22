import type { AssignmentId } from "../common/AssignmentId.ts";
import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * Payload of factory.lease.queued.v1: a lease request was enqueued waiting for resource slots.
 */
export interface LeaseQueuedEvent {
  requestId: Id;
  /**
   * @minItems 1
   */
  resourceIds: Id[];
  itemId: ItemId;
  assignmentId: AssignmentId;
  runId: RunId;
  priority: number;
  position: number;
}
