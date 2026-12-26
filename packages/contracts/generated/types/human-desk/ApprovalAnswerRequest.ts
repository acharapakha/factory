import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Asks for the stored answer to an approval of this item. Each request reads what is stored at that moment.
 */
export interface ApprovalAnswerRequest {
  projectId: ProjectId;
  itemId: ItemId;
  approvalId: Id;
}
