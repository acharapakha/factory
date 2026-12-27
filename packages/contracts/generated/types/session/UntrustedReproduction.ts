import type { Digest } from "../common/Digest.ts";

/**
 * A claim by untrusted code. It can allow a writer to start. It never authorizes approval or shipping.
 */
export interface UntrustedReproduction {
  resultDigest: Digest;
  outcome:
    | {
        variant: "refused";
        reason:
          | "invalid_test"
          | "test_present"
          | "test_changed"
          | "withheld"
          | "cancelled"
          | "cleanup_failed"
          | "timeout"
          | "inconclusive"
          | "already_passes"
          | "still_fails"
          | "proof_mismatch"
          | "unavailable";
      }
    | {
        variant: "red";
        baseRevision: string;
        path: string;
        testDigest: Digest;
        runnerDigest: Digest;
        name: string;
        line: number;
        column: number;
      };
}
