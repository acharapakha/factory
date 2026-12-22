import type { Id } from "../common/Id.ts";
import type { Scope } from "../common/Scope.ts";
import type { VerifiedHumanOutcome } from "../human-desk/VerifiedHumanOutcome.ts";

/**
 * Commit the final fact and enqueue one closing signal per remaining waiter in one transaction keyed by (scope.projectId, workflowId, effectSeq). Bind workflowId, stepId and outcome.stepId to one step. Under the step row lock shared with joins, withdrawals and reports, mark every stored report without a workflow judgment as late_report and enqueue its post in the same transaction. Use the report's committed publication keys so retries post it exactly once. The workflow posts only the reports it judged. Require a stored owner decline for owner_cancelled or a last withdrawal with no remaining waiters for item_cancelled. For done, resolve verificationEvidenceRef to a stored met observation for this project and step or refuse with UNVERIFIED_CLOSING_EVIDENCE.
 */
export interface RecordStepRequest {
  workflowId: string;
  effectSeq: number;
  stepId: Id;
  scope: Scope;
  outcome: VerifiedHumanOutcome;
}
