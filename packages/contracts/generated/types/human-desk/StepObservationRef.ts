import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";

/**
 * Reference to a stored external-system observation for a human step, carrying its step identity, observation evidence ID, outcome and observation time. Structurally distinct from StepReportRef; only a stored "met" observation belonging to the step may close it as done.
 */
export interface StepObservationRef {
  kind: "observation";
  stepId: Id;
  evidenceRef: Id;
  result: "met" | "unmet" | "not_found";
  observedAt: Instant;
}
