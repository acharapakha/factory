import type { Id } from "../common/Id.ts";

/**
 * Payload of factory.resource.health_changed.v1: a resource transitioned between active and unhealthy following a health probe.
 */
export interface ResourceHealthChangedEvent {
  resourceId: Id;
  previousStatus: "active" | "unhealthy";
  status: "active" | "unhealthy";
  reasonCode?: string;
}
