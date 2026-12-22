import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";

/**
 * Current lifecycle status and active lease counts of a project resource.
 */
export interface ResourceStatus {
  resourceId: Id;
  name: string;
  kind: string;
  capacity: number;
  status: "registering" | "active" | "unhealthy" | "draining" | "retired" | "registration_failed";
  activeLeaseCount: number;
  drainedRequestCount?: number;
  updatedAt: Instant;
}
