import type { Id } from "../common/Id.ts";

/**
 * The input of releases.verifyDeployment.v1: check that activation, health and the deployment receipts of an operation agree before a commit.
 */
export interface VerifyDeploymentRequest {
  releaseId: Id;
  candidateRef: Id;
  operationKey: Id;
  /**
   * @minItems 1
   */
  receiptRefs: Id[];
}
