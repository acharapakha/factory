import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { Scope } from "../common/Scope.ts";

/**
 * The result of releases.freeze.v1: the immutable inputs every later promotion step receives, with the settings snapshots of the target scope, bound by digest. A first release has no predecessor.
 */
export interface FrozenCandidate {
  candidateRef: Id;
  releaseId: Id;
  manifestRef: Id;
  predecessorRef?: Id;
  targetScope: Scope;
  sourceRevision: Id;
  suiteRef: Id;
  checkPlanRef: Id;
  /**
   * @minItems 1
   */
  settingsSnapshotRefs: Id[];
  strategy: "all_at_once" | "canary";
  changedFamilies: string[];
  digest: Digest;
}
