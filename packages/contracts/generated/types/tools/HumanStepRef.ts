import type { Id } from "../common/Id.ts";

/**
 * Reference to a human step returned when requesting or joining a step.
 */
export interface HumanStepRef {
  stepId: Id;
  state: "preparing" | "with_human" | "reported" | "verifying" | "done" | "cancelled";
}
