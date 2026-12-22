import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { DeterministicCondition } from "../security/DeterministicCondition.ts";
import type { StepTarget } from "../security/StepTarget.ts";

/**
 * Resolved scope facts and live code-host observations stored by the broker for one planned effect step, so the ship gate can build each ApprovalStepScope without trusting caller-supplied fields. A green checks observation carries its evidenceRef (rule step-checks-evidence in src/rules-ship.ts).
 */
export interface StepScopeFacts {
  operationKey: Id;
  stepId: Id;
  action: Id;
  targetRef: StepTarget;
  audience: Digest;
  finalRepresentationDigest: Digest;
  artifactRevision: string;
  /**
   * Ordered; not a set, so reordering changes the step scope digest.
   */
  conditions: DeterministicCondition[];
  branchHead?: string;
  /**
   * Whether the proposed head includes the live base revision; false means stale, absent means unknown.
   */
  headIncludesBase?: boolean;
  checks?: {
    status: "green" | "red" | "running" | "missing";
    evidenceRef?: Id;
  };
  observedAt: Instant;
}
