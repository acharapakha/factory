import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { AssessmentOutcome } from "../tools/AssessmentOutcome.ts";

/**
 * The result sealed with the validator's producer identity. Resolve the references against the frozen input and verify the producer before acting on the recommendation.
 */
export interface ValidatorTaskResult {
  triggerId: Id;
  inputDigest: Digest;
  outcome: AssessmentOutcome;
  rationaleRef: Id;
  /**
   * @minItems 1
   */
  evidenceRefs: Id[];
  adviceRef?: Id;
}
