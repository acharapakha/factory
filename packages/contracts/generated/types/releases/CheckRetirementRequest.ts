import type { Id } from "../common/Id.ts";

/**
 * The input of releases.checkRetirement.v1: may a draining release's build be retired.
 */
export interface CheckRetirementRequest {
  releaseId: Id;
  candidateRef: Id;
  manifestRef: Id;
}
