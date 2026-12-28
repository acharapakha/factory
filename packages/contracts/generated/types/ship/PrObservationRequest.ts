import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Observe the pull request proved by this item's completed publication. Reuse the request ID for a retry.
 */
export interface PrObservationRequest {
  projectId: ProjectId;
  itemId: ItemId;
  traversalId: Id;
  stageId: string;
  requestId: Id;
  operationKey: Id;
}
