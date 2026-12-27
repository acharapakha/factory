import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Claim the turn queued on entering this traversal. Each contender keeps one claimId through retries and waits. A traversal that is no longer active is refused.
 */
export interface StageTurnRequest {
  projectId: ProjectId;
  itemId: ItemId;
  traversalId: Id;
  claimId: Id;
}
