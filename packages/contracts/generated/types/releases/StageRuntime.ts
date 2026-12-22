import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * The runtime selection persisted for one stage traversal, keyed by (projectId, itemId, traversalId). Parallel assignments, retries and failover use eligible profiles from this recorded set; a rework re-entry is a new traversal with a new selection.
 */
export interface StageRuntime {
  projectId: ProjectId;
  itemId: ItemId;
  traversalId: Id;
  itemManifestRef: Id;
  runtimeManifestRef: Id;
  selectionRevision: number;
  settingsSnapshotRef: Id;
  compatibilityEvidenceRef: Id;
}
