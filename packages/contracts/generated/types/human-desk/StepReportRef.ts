import type { Id } from "../common/Id.ts";

/**
 * Reference to a stored report submitted by the assigned person for a human step. Structurally distinct from StepObservationRef; a person's report is input, never proof of completion.
 */
export interface StepReportRef {
  kind: "report";
  stepId: Id;
  reportId: Id;
}
