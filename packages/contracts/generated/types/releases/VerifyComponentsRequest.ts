import type { Id } from "../common/Id.ts";

/**
 * The input of releases.verifyComponents.v1: check the identity, provenance and kind-specific invariants of a frozen candidate.
 */
export interface VerifyComponentsRequest {
  releaseId: Id;
  candidateRef: Id;
}
