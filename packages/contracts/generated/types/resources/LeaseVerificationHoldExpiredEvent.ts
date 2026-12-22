import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";

/**
 * Payload of factory.lease.verification_hold_expired.v1: a workflow verification hold reached its deadline and entered release_pending for revocation and reset.
 */
export interface LeaseVerificationHoldExpiredEvent {
  leaseId: Id;
  /**
   * @minItems 1
   */
  resourceIds: Id[];
  leaseGeneration: number;
  verificationRef: Id;
  expiredAt: Instant;
}
