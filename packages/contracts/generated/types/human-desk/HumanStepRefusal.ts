/**
 * Typed refusal returned when a human step cannot be opened or joined, covering unsupported steps, invalid parameters, detected secrets and prior owner cancellation. Carries closed codes only, with no free text; the message is rendered where it is shown.
 */
export interface HumanStepRefusal {
  refused: true;
  reason: "unsupported_step" | "invalid_parameters" | "secret_detected" | "declined_by_owner";
}
