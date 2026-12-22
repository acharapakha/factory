import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Record one finite edge extension using the scoped commandKey as requestId. Check the owner decision, citation, edge and increment against the stored receipt and pinned definition. Return the original receipt on retry. Never reset a counter or change a project setting.
 */
export interface ItemExtensionRequest {
  requestId: Id;
  projectId: ProjectId;
  itemId: ItemId;
  edgeId: string;
  extraTraversals: number;
  citationRef: Id;
}
