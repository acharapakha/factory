import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * Payload of factory.lease.expired.v1: a run-held lease reached its expiry without renewal and entered release_pending for revocation and reset.
 */
export interface LeaseExpiredEvent {
  leaseId: Id;
  /**
   * @minItems 1
   */
  resourceIds: Id[];
  leaseGeneration: number;
  holderRunId?: RunId;
  expiredAt: Instant;
}
