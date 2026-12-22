import type { ActorRef } from "../common/ActorRef.ts";
import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { ApprovalStepScope } from "../security/ApprovalStepScope.ts";

/**
 * One approval decision over an immutable, ordered, non-empty list of step scopes. scopeDigest covers the whole approval and is never an invocation key: every step of a gate shares it. evidenceDigest is the digest of the whole ApprovalEvidenceBundle shown to the approver. An action approval covers one step and expires; a gate has no actionKind, no expiry and riskTier T3; no two steps share an identity (rules approval-kind and steps-distinct in src/rules.ts).
 */
export interface ApprovalScope {
  approvalId: Id;
  kind: "action" | "gate";
  actionKind?: "ordinary" | "release";
  actorRef: ActorRef;
  approverEligibilityRef: Id;
  policyRevision: Id;
  expiresAt?: Instant;
  riskTier: "T0" | "T1" | "T2" | "T3";
  evidenceRefs: Id[];
  evidenceDigest: Digest;
  /**
   * @minItems 1
   */
  steps: ApprovalStepScope[];
  scopeDigest: Digest;
}
