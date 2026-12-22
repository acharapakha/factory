import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";

/**
 * Payload of factory.lease.quarantined.v1: a lease slot moved fail-closed to quarantined after revocation failure, reset failure, authorization denial or ambiguous reset claim expiry.
 */
export interface LeaseQuarantinedEvent {
  leaseId: Id;
  /**
   * @minItems 1
   */
  resourceIds: Id[];
  leaseGeneration: number;
  failureReason: "revocation_failed" | "reset_failed" | "reset_claim_expired_ambiguous" | "hook_authorization_denied";
  quarantinedAt: Instant;
}
