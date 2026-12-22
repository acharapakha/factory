import type { Id } from "../common/Id.ts";
import type { Scope } from "../common/Scope.ts";

/**
 * The input of releases.assessImpact.v1: fan out the impact of a halt, revocation or rollback across the affected projects.
 */
export interface AssessImpactRequest {
  releaseId: Id;
  candidateRef: Id;
  trigger: "halt" | "revocation" | "rollback";
  triggerRef: Id;
  affectedScope: Scope;
}
