import type { Id } from "../common/Id.ts";

/**
 * Result of lease_queue_position: current queue rank, granted lease reference, or denial/quarantine state for a lease request.
 */
export interface QueuePosition {
  requestId: Id;
  status: "queued" | "held" | "denied" | "cancelled" | "quarantined";
  position?: number;
  /**
   * @minItems 1
   */
  resourceIds: Id[];
  leaseId?: Id;
  leaseGeneration?: number;
  reasonCode?: string;
}
