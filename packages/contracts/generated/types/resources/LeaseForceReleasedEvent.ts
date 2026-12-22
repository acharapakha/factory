import type { Id } from "../common/Id.ts";

/**
 * Payload of factory.lease.force_released.v1: an authenticated human owner initiated a fenced reset from quarantined with a bumped generation and fresh resetAttemptId.
 */
export interface LeaseForceReleasedEvent {
  leaseId: Id;
  /**
   * @minItems 1
   */
  resourceIds: Id[];
  previousGeneration: number;
  leaseGeneration: number;
  resetAttemptId: string;
  reason: "owner_verified_clean" | "manual_reset_completed" | "incident_recovery";
}
