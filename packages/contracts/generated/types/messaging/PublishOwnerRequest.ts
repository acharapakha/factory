import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Publish a stored owner intent after verifying the scoped command receipt and intended message.
 */
export interface PublishOwnerRequest {
  projectId: ProjectId;
  commandKey: string;
  intentRef: Id;
  messageId: Id;
}
