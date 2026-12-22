import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { DeterministicCondition } from "../security/DeterministicCondition.ts";
import type { StepTarget } from "../security/StepTarget.ts";

/**
 * One step of an approval: what that step, and no other, is authorized to do. stepScopeDigest is the digest of this entry without stepScopeDigest (absent optional fields omitted, never null), computed only by stepScopeDigest in the ./digest entry; it keys the step's invocation record with the approval ID.
 */
export interface ApprovalStepScope {
  operationKey: Id;
  stepId: Id;
  action: Id;
  targetRef: StepTarget;
  audience: Digest;
  finalRepresentationDigest: Digest;
  artifactRevision?: string;
  evidenceDigest: Digest;
  /**
   * Ordered; not a set, so reordering changes the digest.
   */
  conditions: DeterministicCondition[];
  /**
   * Exactly one in this major; the invocation record keyed by (approvalId, stepScopeDigest) holds one use.
   */
  maximumInvocations: 1;
  stepScopeDigest: Digest;
}
