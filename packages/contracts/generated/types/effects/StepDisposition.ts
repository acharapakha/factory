import type { Id } from "../common/Id.ts";
import type { ReceiptState } from "../effects/ReceiptState.ts";

/**
 * The reported outcome of one effect step, with the observations and evidence behind it.
 */
export interface StepDisposition {
  operationId: Id;
  stepId: Id;
  receiptState: ReceiptState;
  authStateRef?: Id;
  observationRefs: Id[];
  completionEvidenceRef?: Id;
  recoveryRef?: Id;
}
