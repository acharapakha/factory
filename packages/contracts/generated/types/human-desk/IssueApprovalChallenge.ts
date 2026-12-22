import type { Digest } from "../common/Digest.ts";

/**
 * Request a session challenge for the displayed scope.
 */
export interface IssueApprovalChallenge {
  expectedDigest: Digest;
}
