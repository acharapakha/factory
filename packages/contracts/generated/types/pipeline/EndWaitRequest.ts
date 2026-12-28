import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Ask for a place back for the same delivery. A repeat keeps its priority.
 */
export interface EndWaitRequest {
  projectId: ProjectId;
  itemId: ItemId;
  traversalId: Id;
}
