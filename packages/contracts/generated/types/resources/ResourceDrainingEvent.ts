import type { Id } from "../common/Id.ts";

/**
 * Payload of factory.resource.draining.v1: retirement was requested on a resource with active leases; queued waiters were drained and new acquires are refused.
 */
export interface ResourceDrainingEvent {
  resourceId: Id;
  activeLeaseCount: number;
  drainedRequestCount: number;
  reason: "decommissioned" | "replaced" | "maintenance" | "policy_revoked";
}
