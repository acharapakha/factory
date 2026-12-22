import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";

/**
 * Payload of factory.lease.reset_verified.v1: access revocation and reset succeeded under matching leaseGeneration and resetAttemptId, making the slot available.
 */
export interface LeaseResetVerifiedEvent {
  leaseId: Id;
  /**
   * @minItems 1
   */
  resourceIds: Id[];
  leaseGeneration: number;
  resetAttemptId: string;
  accessRevoked: true;
  enforcedMinGeneration: number;
  summaryDigest?: Digest;
  verifiedAt: Instant;
}
