import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Open or withdraw the owner question for the stored escalation, keyed by item and trigger.
 */
export interface CheckInQuestionRequest {
  projectId: ProjectId;
  itemId: ItemId;
  triggerId: Id;
  operation: "open" | "withdraw";
}
