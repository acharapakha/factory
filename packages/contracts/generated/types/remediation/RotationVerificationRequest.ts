import type { Causation } from "../common/Causation.ts";
import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Input to remediation.verifyRotation.v1: verify that a credential rotation human step completed and the leaked value is no longer active.
 */
export interface RotationVerificationRequest {
  projectId: ProjectId;
  detectionId: Id;
  humanStepId: Id;
  causation: Causation;
}
