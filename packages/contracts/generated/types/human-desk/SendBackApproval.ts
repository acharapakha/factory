import type { Digest } from "../common/Digest.ts";

/**
 * Close the displayed request for good and have the same work tried again, starting from this change. `note` says what should be different. The agent reads it word for word, and it is stored. The factory writes it into nothing that it publishes.
 */
export interface SendBackApproval {
  expectedDigest: Digest;
  note: string;
}
