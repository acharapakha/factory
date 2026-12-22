import type { Destination } from "../common/Destination.ts";
import type { Id } from "../common/Id.ts";

/**
 * The check immediately before every dispatch attempt. allowed means every check field holds; denied means at least one does not (rule final-check-result in src/rules.ts). A denial whose only false field is conditionsSatisfied is a condition_unmet, which keeps the approval; any other denial is denied.
 */
export interface FinalCheck {
  approvalId?: Id;
  operationId: Id;
  operationKey: Id;
  stepId: Id;
  generationValid: boolean;
  policyRevision: Id;
  targetPreconditionsMatch: boolean;
  digestMatches: boolean;
  audienceMatches: boolean;
  conditionsSatisfied: boolean;
  revocationClear: boolean;
  approvalValid: boolean;
  destination: Destination;
  result: "allowed" | "denied" | "reassessment_required";
  evidenceRef: Id;
}
