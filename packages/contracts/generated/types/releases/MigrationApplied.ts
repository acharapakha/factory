import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * The recorded migration and replacement manifest. Preserve the transferred counters and obligations. A gate whose position has passed is absent. A mandatory outstanding check must be reassessed.
 */
export interface MigrationApplied {
  projectId: ProjectId;
  itemId: ItemId;
  boundaryTraversalId: Id;
  nextStage: string;
  migrationId: Id;
  itemManifestRef: Id;
  absentGateIds: Id[];
}
