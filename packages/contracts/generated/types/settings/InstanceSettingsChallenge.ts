import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { IssueInstanceSettingsChallenge } from "../settings/IssueInstanceSettingsChallenge.ts";

/**
 * Instance challenge status and the references available while verified.
 */
export interface InstanceSettingsChallenge {
  subject: IssueInstanceSettingsChallenge;
  challengeId: Id;
  method: "totp";
  expiresAt: Instant;
  state: "issued" | "verified" | "locked" | "expired" | "cancelled" | "consumed";
  stepUpProof?: Id;
  privilegedGrantRef?: Id;
}
