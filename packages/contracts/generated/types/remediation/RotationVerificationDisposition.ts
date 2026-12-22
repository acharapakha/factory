import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * Result of remediation.verifyRotation.v1: restricted to the two outcomes of rotation verification (contained with still_active, or rotated_verified with verified), never a later remediation state such as tombstoned or closed.
 */
export interface RotationVerificationDisposition {
  remediationId: Id;
  state: "contained" | "rotated_verified";
  completedAt: Instant;
  affectedRunIds: RunId[];
  remaining: Id[];
  rotation: "verified" | "still_active";
}
