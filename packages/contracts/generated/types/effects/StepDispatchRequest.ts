import type { Digest } from "../common/Digest.ts";
import type { Fence } from "../common/Fence.ts";
import type { Id } from "../common/Id.ts";
import type { Scope } from "../common/Scope.ts";

/**
 * The input of effect.dispatch.v1: dispatch one step of an operation for one dispatch attempt, rechecked under the current fence. A step that needs approval names the approval and the step-scope digest it consumes.
 */
export interface StepDispatchRequest {
  operationId: Id;
  operationKey: Id;
  stepId: Id;
  scope: Scope;
  dispatchAttemptId: Id;
  fence?: Fence;
  approval?: {
    approvalId: Id;
    stepScopeDigest: Digest;
  };
}
