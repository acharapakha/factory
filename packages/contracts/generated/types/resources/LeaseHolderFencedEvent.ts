import type { Id } from "../common/Id.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * Payload of factory.lease.holder_fenced.v1: a lease's holding run attempt was superseded or terminated, moving the lease into release_pending for revocation and reset.
 */
export interface LeaseHolderFencedEvent {
  leaseId: Id;
  /**
   * @minItems 1
   */
  resourceIds: Id[];
  leaseGeneration: number;
  holderRunId: RunId;
}
