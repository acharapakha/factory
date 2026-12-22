import type { Id } from "../common/Id.ts";

/**
 * Payload of factory.resource.registration_failed.v1: resource registration failed setup or hook authorization.
 */
export interface ResourceRegistrationFailedEvent {
  resourceId: Id;
  name: string;
  kind: string;
  reasonCode: string;
}
