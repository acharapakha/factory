import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Load the stored owner command by commandKey and verify its project, item, extension decision, citation and finite edge increment against the pinned definition. Return the original receipt on retry. Never reset a counter or change a project setting.
 */
export interface ItemExtensionRequest {
  projectId: ProjectId;
  itemId: ItemId;
  commandKey: string;
}
