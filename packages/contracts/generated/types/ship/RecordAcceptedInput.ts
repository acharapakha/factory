import type { Id } from "../common/Id.ts";
import type { Scope } from "../common/Scope.ts";

/**
 * Input to gate.recordAccepted.v1: records an accepted revision once an approved ship operation completes its merge step.
 */
export interface RecordAcceptedInput {
  scope: Scope;
  operationKey: Id;
  approvalId: Id;
  /**
   * When set by gate.outsideReview.v1 after observing a conflict, close the pending merge approval.
   */
  closePending?: true;
  mergeStepId: Id;
}
