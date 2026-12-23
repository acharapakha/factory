import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * The open challenge of this approval and session, and how the server wants it answered. `totp` takes a code from the owner's authenticator or a recovery code. `yes` takes the word yes. The answer is never returned.
 */
export interface ApprovalQuestion {
  projectId: ProjectId;
  approvalId: Id;
  challengeId: Id;
  method: "totp" | "yes";
  expiresAt: Instant;
  state: "issued" | "verified" | "locked" | "expired" | "cancelled";
}
