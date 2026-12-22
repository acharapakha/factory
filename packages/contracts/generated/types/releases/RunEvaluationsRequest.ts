import type { Id } from "../common/Id.ts";

/**
 * The input of releases.runEvaluations.v1 (host): run the frozen suite against a manifest with its protected fixtures, in an isolated evaluation project.
 */
export interface RunEvaluationsRequest {
  releaseId: Id;
  candidateRef: Id;
  suiteRef: Id;
  manifestRef: Id;
  fixtureRefs: Id[];
}
