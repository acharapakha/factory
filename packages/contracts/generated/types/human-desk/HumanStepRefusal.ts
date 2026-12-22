/**
 * Typed refusal returned by humanDesk.requestStep.v1 when a human step cannot be opened or joined.
 */
export interface HumanStepRefusal {
  refused: true;
  reason: "unsupported_step" | "invalid_parameters" | "secret_detected" | "declined_by_owner";
  message: string;
}
