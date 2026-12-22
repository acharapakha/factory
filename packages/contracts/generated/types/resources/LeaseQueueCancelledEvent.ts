import type { AssignmentId } from "../common/AssignmentId.ts";
import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * Payload of factory.lease.queue_cancelled.v1: a queued lease request was removed because its claimant run ended, was fenced or cancelled.
 */
export interface LeaseQueueCancelledEvent {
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
