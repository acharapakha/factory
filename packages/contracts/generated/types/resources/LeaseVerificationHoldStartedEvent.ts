import type { AssignmentId } from "../common/AssignmentId.ts";
import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { ItemId } from "../common/ItemId.ts";

/**
 * Payload of factory.lease.verification_hold_started.v1: a run-held lease transferred to a workflow verification hold bounded by holdDeadline.
 */
export interface LeaseVerificationHoldStartedEvent {
  leaseId: Id;
  /**
   * @minItems 1
   */
  resourceIds: Id[];
  leaseGeneration: number;
  itemId: ItemId;
  assignmentId: AssignmentId;
  verificationRef: Id;
  holdDeadline: Instant;
}
