import type { Id } from "../common/Id.ts";

/**
 * Input to humanDesk.stepCancelled.v1: notifies HumanStepWorkflow that the owner declined the step.
 */
export interface HumanStepCancelledSignal {
  stepId: Id;
  reason: string;
}
