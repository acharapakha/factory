import type { CommandId } from "../common/CommandId.ts";
import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Prompts the item to check migration at its next stage boundary. The signal grants no authority.
 */
export interface MigrationRequiredSignal {
  commandId: CommandId;
  projectId: ProjectId;
  itemId: ItemId;
  targetManifestRef: Id;
  planRef: Id;
}
