import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";

/**
 * Result of lease.release.v1: whether the lease was released, reset is pending, or the generation was stale.
 */
export interface LeaseReleaseDisposition {
  leaseId: Id;
  state: "released" | "reset_pending" | "already_released" | "stale_generation";
  releasedAt?: Instant;
}
