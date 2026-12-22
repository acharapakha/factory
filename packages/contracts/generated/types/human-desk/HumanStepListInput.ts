/**
 * Page through open steps for the current principal.
 */
export interface HumanStepListInput {
  state?: "open";
  limit?: number;
  cursor?: string;
}
