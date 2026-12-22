import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";

/**
 * Reference and summary returned when a project resource is registered.
 */
export interface ResourceRef {
  resourceId: Id;
  name: string;
  kind: string;
  capacity: number;
  status: "registering" | "active" | "unhealthy" | "draining" | "retired" | "registration_failed";
  providerConnector: string;
  createdAt: Instant;
}
