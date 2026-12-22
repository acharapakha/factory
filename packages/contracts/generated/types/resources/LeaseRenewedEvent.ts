import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";

/**
 * Payload of factory.lease.renewed.v1: a run heartbeat or verification hold renewal extended a lease expiry.
 */
export interface LeaseRenewedEvent {
  leaseId: Id;
  /**
   * @minItems 1
   */
  resourceIds: Id[];
  leaseGeneration: number;
  holderKind: "run" | "workflow";
  heartbeatId?: Id;
  expiresAt: Instant;
}
