import type { Id } from "../common/Id.ts";
import type { Scope } from "../common/Scope.ts";

/**
 * The input of releases.setCanarySelection.v1: point a scope's canary channel at a manifest for an experiment, if the pointer is still at the expected revision.
 */
export interface SetCanarySelectionRequest {
  releaseId: Id;
  candidateRef: Id;
  experimentId: Id;
  manifestRef: Id;
  targetScope: Scope;
  expectedPointerRevision: number;
}
