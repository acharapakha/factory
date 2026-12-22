import type { Id } from "../common/Id.ts";

/**
 * The verified owner decision. A step decision goes through broker reconciliation. Omit stepId only for an operation-wide wait. A retry still requires the final check.
 */
export interface OperationDecision {
  operationId: Id;
  decision: "adopt" | "retry" | "abandon";
  citationRef: Id;
  stepId?: Id;
}
