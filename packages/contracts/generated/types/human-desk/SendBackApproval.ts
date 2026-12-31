import type { Digest } from "../common/Digest.ts";

/**
 * Close the displayed request for good and have the same work tried again, starting from this change. `note` says what should be different. The agent reads it word for word, and it is stored. The factory writes it into nothing that it publishes. If the next review finds the note followed and objects to nothing, the change can go on without another question. With `showNext` the next version waits for the owner in any case. Only the owner can ask for that.
 */
export interface SendBackApproval {
  expectedDigest: Digest;
  note: string;
  showNext?: boolean;
}
