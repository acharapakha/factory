import type { Id } from "../common/Id.ts";

/**
 * Result of lease.release.v1: pairwise-disjoint sets of leases released, already released and transferred into verification holds, plus queued requests cancelled and resources quarantined during release.
 */
export interface LeaseReleaseDisposition {
  releasedLeaseIds: Id[];
  alreadyReleasedLeaseIds: Id[];
  heldForVerificationLeaseIds: Id[];
  cancelledRequestIds: Id[];
  quarantinedResourceIds: Id[];
}
