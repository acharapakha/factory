import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Give up a delivery turn and its place while keeping the ticket open.
 */
export interface StartWaitRequest {
  projectId: ProjectId;
  itemId: ItemId;
  traversalId: Id;
  /**
   * The publication's operation key, or null while waiting for the target branch.
   */
  publication: string | null;
}
