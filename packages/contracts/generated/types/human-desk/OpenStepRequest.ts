import type { Id } from "../common/Id.ts";
import type { Scope } from "../common/Scope.ts";

/**
 * Input to humanDesk.openStep.v1: build and store the step's instructions and resolve its schedules.
 */
export interface OpenStepRequest {
  stepId: Id;
  scope: Scope;
}
