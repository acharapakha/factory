import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Input to remediation.verifyRotation.v1: verify that a credential rotation completed before resuming work.
 */
export interface RotationVerificationRequest {
  projectId: ProjectId;
  credentialRef: Id;
  rotatedAt: Instant;
}
