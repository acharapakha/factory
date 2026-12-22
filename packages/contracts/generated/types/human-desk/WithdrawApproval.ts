import type { Digest } from "../common/Digest.ts";

/**
 * Withdraw unused authority for the displayed scope.
 */
export interface WithdrawApproval {
  expectedDigest: Digest;
}
