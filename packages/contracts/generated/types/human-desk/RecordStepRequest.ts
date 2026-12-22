import type { Id } from "../common/Id.ts";
import type { Scope } from "../common/Scope.ts";
import type { VerifiedHumanOutcome } from "../human-desk/VerifiedHumanOutcome.ts";

/**
 * Input to humanDesk.recordStep.v1: commit the final fact, update the step row and waiters, and enqueue one closing signal per waiter in one transaction. Identity is (workflowId, effectSeq). workflowId, stepId and outcome.stepId must identify the same step (rule record-step-bound).
 */
export interface RecordStepRequest {
  workflowId: string;
  effectSeq: number;
  stepId: Id;
  scope: Scope;
  outcome: VerifiedHumanOutcome;
}
