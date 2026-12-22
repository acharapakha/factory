import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";

/**
 * Challenge metadata for this approval and session. No code or proof is returned.
 */
export interface ApprovalChallenge {
  approvalId: Id;
  challengeId: Id;
  method: "totp";
  expiresAt: Instant;
  state: "issued" | "verified" | "locked" | "expired" | "cancelled";
}
