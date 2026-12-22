import type { AssignmentId } from "../common/AssignmentId.ts";
import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * Payload of factory.lease.granted.v1: a lease was granted across its requested resources.
 */
export interface LeaseGrantedEvent {
  leaseId: Id;
  requestId: Id;
  /**
   * @minItems 1
   */
  resourceIds: Id[];
  leaseGeneration: number;
  itemId: ItemId;
  assignmentId: AssignmentId;
  runId: RunId;
  accessHandleRef?: Id;
  expiresAt: Instant;
}
