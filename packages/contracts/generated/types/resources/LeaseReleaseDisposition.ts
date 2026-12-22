import type { Id } from "../common/Id.ts";

/**
 * Result of lease.release.v1: the sets of leases released, already released, transferred into verification holds, queued requests cancelled and resources quarantined during release.
 */
export interface LeaseReleaseDisposition {
  releasedLeaseIds: Id[];
  alreadyReleasedLeaseIds: Id[];
  heldForVerificationLeaseIds: Id[];
  cancelledRequestIds: Id[];
  quarantinedResourceIds: Id[];
}
