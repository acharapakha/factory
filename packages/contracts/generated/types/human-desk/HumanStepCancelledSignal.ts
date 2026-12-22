import type { Id } from "../common/Id.ts";

/**
 * Input to humanDesk.stepCancelled.v1: notifies HumanStepWorkflow that the step was cancelled. Carries a closed reason code only, with no free text; any message is rendered where it is shown.
 */
export interface HumanStepCancelledSignal {
  stepId: Id;
  reason: "owner_cancelled" | "item_cancelled";
}
