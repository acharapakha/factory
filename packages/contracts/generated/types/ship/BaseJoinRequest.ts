import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Join the finished change of a recorded stage traversal with its target branch, which moved before the push or merge. Reuse the request for the first answer. The number is the join's place among all joins of the item, over all its traversals. A second request with the same number is refused.
 */
export interface BaseJoinRequest {
  projectId: ProjectId;
  itemId: ItemId;
  traversalId: Id;
  stageId: string;
  requestId: Id;
  number: number;
  pushed?: {
    operationId: Id;
    approvalId: Id;
  };
}
