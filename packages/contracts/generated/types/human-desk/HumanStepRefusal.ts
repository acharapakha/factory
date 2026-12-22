/**
 * Typed refusal returned when a human step cannot be opened or joined, covering unsupported steps, invalid parameters, detected secrets and prior owner cancellation.
 */
export interface HumanStepRefusal {
  refused: true;
  reason: "unsupported_step" | "invalid_parameters" | "secret_detected" | "declined_by_owner";
  message: string;
}
