import type { Id } from "../common/Id.ts";
import type { Scope } from "../common/Scope.ts";

/**
 * Input to gate.recordAccepted.v1: records an accepted revision once an approved ship operation completes its merge step.
 */
export interface RecordAcceptedInput {
  scope: Scope;
  operationKey: Id;
  approvalId: Id;
  mergeStepId: Id;
}
