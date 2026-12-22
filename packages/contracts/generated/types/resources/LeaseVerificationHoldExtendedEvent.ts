import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";

/**
 * Payload of factory.lease.verification_hold_extended.v1: an authenticated human owner extended an expired verification hold from release_pending with a bounded new holdDeadline.
 */
export interface LeaseVerificationHoldExtendedEvent {
  leaseId: Id;
  /**
   * @minItems 1
   */
  resourceIds: Id[];
  leaseGeneration: number;
  verificationRef: Id;
  newHoldDeadline: Instant;
}
