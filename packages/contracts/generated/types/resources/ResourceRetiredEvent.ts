import type { Id } from "../common/Id.ts";

/**
 * Payload of factory.resource.retired.v1: a resource cleared its last lease and is retired.
 */
export interface ResourceRetiredEvent {
  resourceId: Id;
  drainedRequestCount: number;
  reason: "decommissioned" | "replaced" | "maintenance" | "policy_revoked";
}
