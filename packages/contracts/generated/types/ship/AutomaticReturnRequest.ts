import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Request a return for the exact merge attempt denied on this ship traversal. Retry with the same request to read the first recorded answer. A different request for that traversal conflicts.
 */
export interface AutomaticReturnRequest {
  projectId: ProjectId;
  itemId: ItemId;
  traversalId: Id;
  stageId: string;
  requestId: Id;
  approvalId: Id;
  operationId: Id;
  dispatchAttemptId: Id;
}
