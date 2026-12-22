import type { Id } from "../common/Id.ts";

/**
 * Publish a stored owner intent after verifying the scoped command receipt and intended message.
 */
export interface PublishOwnerRequest {
  commandKey: string;
  intentRef: Id;
  messageId: Id;
}
