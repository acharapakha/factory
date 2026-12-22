import type { Id } from "../common/Id.ts";
import type { Scope } from "../common/Scope.ts";
import type { VerifiedHumanOutcome } from "../human-desk/VerifiedHumanOutcome.ts";

/**
 * Input to humanDesk.recordStep.v1: commit the final fact, update the step row and waiters, and enqueue one closing signal per waiter in one transaction. Identity is (scope.projectId, workflowId, effectSeq). workflowId, stepId and outcome.stepId must identify the same step (rule record-step-bound). For a done outcome, recordStep must resolve verificationEvidenceRef against stored observations of the same project and step and refuse with UNVERIFIED_CLOSING_EVIDENCE when it is missing or refers to a report.
 */
export interface RecordStepRequest {
  workflowId: string;
  effectSeq: number;
  stepId: Id;
  scope: Scope;
  outcome: VerifiedHumanOutcome;
}
