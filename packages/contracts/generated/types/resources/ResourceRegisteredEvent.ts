import type { Id } from "../common/Id.ts";

/**
 * Payload of factory.resource.registered.v1: a project resource completed setup and is active.
 */
export interface ResourceRegisteredEvent {
  resourceId: Id;
  name: string;
  kind: string;
  capacity: number;
  providerConnector: string;
}
