import type { Id } from "../common/Id.ts";
import type { Scope } from "../common/Scope.ts";
import type { StepTarget } from "../security/StepTarget.ts";

/**
 * The input of humanDesk.observeStep.v1: look at a human step's external target, on a scheduled poll or on a connector webhook, which names its source event.
 */
export type HumanStepObservationRequest =
  | {
      variant: "poll";
      stepId: Id;
      scope: Scope;
      target: StepTarget;
      criteriaRef: Id;
    }
  | {
      variant: "webhook";
      stepId: Id;
      scope: Scope;
      target: StepTarget;
      criteriaRef: Id;
      sourceEventRef: Id;
    };
