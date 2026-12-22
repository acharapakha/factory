import type { Id } from "../common/Id.ts";

/**
 * Payload of factory.lease.release_pending.v1: a lease left its held state and awaits access revocation and fenced reset before its slot becomes available.
 */
export interface LeaseReleasePendingEvent {
  leaseId: Id;
  /**
   * @minItems 1
   */
  resourceIds: Id[];
  leaseGeneration: number;
  releaseReason:
    | "run_enters_wait"
    | "holder_fenced"
    | "run_ended"
    | "holder_released"
    | "lease_expired"
    | "hold_deadline"
    | "verification_done";
}
