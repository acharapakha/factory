import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Read the first decision recorded for this scoped command. Verify the owner, citation, item, active operation and outstanding wait against the stored receipt. Reject a mismatch.
 */
export interface OperationDecisionRequest {
  projectId: ProjectId;
  itemId: ItemId;
  commandKey: string;
  operationId: Id;
}
