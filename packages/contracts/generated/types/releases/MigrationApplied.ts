import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * The recorded migration and replacement manifest. Preserve the transferred counters and obligations. A gate whose position has passed is absent. The workflow parks if any absent gate is mandatory for the remaining work. Supply the last closed traversal as boundaryTraversalId. Omit it only before the first stage.
 */
export interface MigrationApplied {
  projectId: ProjectId;
  itemId: ItemId;
  boundaryTraversalId?: Id;
  nextStage: string;
  migrationId: Id;
  itemManifestRef: Id;
  absentGates: {
    stageId: string;
    gateId: Id;
    mandatory: boolean;
  }[];
}
