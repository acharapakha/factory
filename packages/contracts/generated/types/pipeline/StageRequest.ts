import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Select a recorded stage traversal. Control verifies the stage and reads its pinned definition, current route and committed results. Reuse the requestId within the project for the first answer. A new assessment or a plan after rework needs a new requestId.
 */
export interface StageRequest {
  projectId: ProjectId;
  itemId: ItemId;
  traversalId: Id;
  stageId: string;
  requestId: Id;
}
