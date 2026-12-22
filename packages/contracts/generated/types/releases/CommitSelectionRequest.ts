import type { Id } from "../common/Id.ts";
import type { Scope } from "../common/Scope.ts";

/**
 * The input of releases.commitSelection.v1: move a scope's channel to a verified manifest, compare-and-set on the pointer revision, with the settings revisions rechecked at commit.
 */
export interface CommitSelectionRequest {
  releaseId: Id;
  candidateRef: Id;
  targetScope: Scope;
  channel: "stable" | "canary";
  manifestRef: Id;
  expectedPointerRevision: number;
  verificationRef: Id;
  settingsRevisionRefs: Id[];
  predecessorRef?: Id;
}
