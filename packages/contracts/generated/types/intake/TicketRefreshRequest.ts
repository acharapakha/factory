import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Read the text of the item's ticket from its tracker as it is now and store it for the next task. Each (projectId, workflowId, effectSeq) stores at most one text.
 */
export interface TicketRefreshRequest {
  projectId: ProjectId;
  itemId: ItemId;
  workflowId: string;
  effectSeq: number;
}
