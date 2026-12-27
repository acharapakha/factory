import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Wake only. The workflow asks storage again for the actual decision.
 */
export interface DirectionReceived {
  projectId: ProjectId;
  itemId: ItemId;
  traversalId: Id;
}
