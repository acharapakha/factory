import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Prompts the item to check migration at its next stage boundary. Exactly one of the scoped commandKey or a triggerRef identifies the signal. Supply targetManifestRef and planRef together or omit both to park the item without a plan. The signal grants no authority.
 */
export interface MigrationRequiredSignal {
  projectId: ProjectId;
  itemId: ItemId;
  commandKey?: string;
  triggerRef?: Id;
  targetManifestRef?: Id;
  planRef?: Id;
}
