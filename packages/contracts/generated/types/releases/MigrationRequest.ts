import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * The input of releases.checkMigration.v1: whether an item may move from its manifest to a target manifest under a migration plan.
 */
export interface MigrationRequest {
  projectId: ProjectId;
  itemId: ItemId;
  itemManifestRef: Id;
  targetManifestRef: Id;
  planRef: Id;
}
