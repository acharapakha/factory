import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * The fact that a traversal's runtime version set changed: the digests before and after (which differ: rule version-set-changes in src/rules-work.ts), the selection revision, the compatibility evidence that allowed it, the boundary at which it takes effect and why.
 */
export interface VersionSetAdvanced {
  projectId: ProjectId;
  itemId: ItemId;
  traversalId: Id;
  oldDigests: Digest[];
  /**
   * @minItems 1
   */
  newDigests: Digest[];
  selectionRevision: number;
  compatibilityEvidenceRef: Id;
  effectiveBoundary: "stage" | "session";
  reason: "promotion" | "rollback" | "safe_substitution";
}
