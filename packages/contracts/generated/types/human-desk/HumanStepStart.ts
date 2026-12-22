import type { ActorRef } from "../common/ActorRef.ts";
import type { Id } from "../common/Id.ts";
import type { Scope } from "../common/Scope.ts";
import type { StepTarget } from "../security/StepTarget.ts";

/**
 * The input that starts the child workflow humanDesk.HumanStepWorkflow.v1 for one human-only step: self-contained instructions by reference, the assignee, the locked guard keys, and the external target and criteria its verification checks.
 */
export interface HumanStepStart {
  stepId: Id;
  scope: Scope;
  preparationRef: Id;
  assignee: ActorRef;
  /**
   * @minItems 1
   */
  guardKeys: string[];
  target: StepTarget;
  criteriaRef: Id;
  verificationHold?: boolean;
}
