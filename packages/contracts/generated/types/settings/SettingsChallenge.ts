import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { IssueSettingsChallenge } from "../settings/IssueSettingsChallenge.ts";

/**
 * Session challenge status and the references issued by successful verification.
 */
export interface SettingsChallenge {
  subject: IssueSettingsChallenge;
  challengeId: Id;
  method: "totp";
  expiresAt: Instant;
  state: "issued" | "verified" | "locked" | "expired" | "cancelled";
  stepUpProof?: Id;
  privilegedGrantRef?: Id;
}
