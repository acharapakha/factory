import type { Id } from "../common/Id.ts";
import type { Scope } from "../common/Scope.ts";

/**
 * The input of releases.haltSelection.v1: stop new selection of a release in a scope at once, for a named trigger and its evidence.
 */
export interface HaltSelectionRequest {
  releaseId: Id;
  candidateRef: Id;
  trigger: "regression_or_withdrawal" | "incident" | "evidence_invalidated" | "containment";
  triggerEvidenceRef: Id;
  affectedScope: Scope;
}
