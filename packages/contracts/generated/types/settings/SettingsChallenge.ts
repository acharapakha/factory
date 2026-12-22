import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { IssueSettingsChallenge } from "../settings/IssueSettingsChallenge.ts";

/**
 * Project challenge status and the references available while verified.
 */
export interface SettingsChallenge {
  projectId: ProjectId;
  subject: IssueSettingsChallenge;
  challengeId: Id;
  method: "totp";
  expiresAt: Instant;
  state: "issued" | "verified" | "locked" | "expired" | "cancelled" | "consumed";
  stepUpProof?: Id;
  privilegedGrantRef?: Id;
}
