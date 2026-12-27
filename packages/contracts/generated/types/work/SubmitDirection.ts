import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";

/**
 * Choose a numbered direction from the sealed brief at the expected item revision, or decline.
 */
export interface SubmitDirection {
  traversalId: Id;
  resultDigest: Digest;
  choice: "1" | "2" | "3" | "4" | "5" | "6" | "decline";
}
