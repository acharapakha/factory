import type { Id } from "../common/Id.ts";

/**
 * Result of humanDesk.openStep.v1: the stored instructions reference and the reminder, re-check and reconciliation schedules resolved when the step opened.
 */
export interface OpenStepResult {
  stepId: Id;
  instructionsRef: Id;
  /**
   * @minItems 1
   * @maxItems 16
   */
  remindAfterMs: number[];
  /**
   * @minItems 1
   * @maxItems 16
   */
  recheckAfterMs: number[];
  reconcileIntervalMs: number;
}
