import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Challenge metadata for this approval and session. No code or proof is returned.
 */
export interface ApprovalChallenge {
  projectId: ProjectId;
  approvalId: Id;
  challengeId: Id;
  method: "totp";
  expiresAt: Instant;
  state: "issued" | "verified" | "locked" | "expired" | "cancelled";
}
