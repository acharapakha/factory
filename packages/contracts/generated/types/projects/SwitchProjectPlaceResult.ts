import type { Digest } from "../common/Digest.ts";

/**
 * Either the words that the owner has to confirm with their digest, or that the choice was made.
 */
export interface SwitchProjectPlaceResult {
  requestId: string;
  state: "review" | "switched";
  /**
   * What agents can do there, in plain words. Present with review.
   */
  text?: string;
  digest?: Digest;
}
