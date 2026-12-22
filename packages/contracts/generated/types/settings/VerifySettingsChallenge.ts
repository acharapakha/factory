import type { Digest } from "../common/Digest.ts";

/**
 * Verify the subject digest using the protected challenge and step-up headers.
 */
export interface VerifySettingsChallenge {
  expectedDigest: Digest;
}
