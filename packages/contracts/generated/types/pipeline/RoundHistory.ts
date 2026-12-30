import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";

/**
 * The number of completed rounds and their retained ends, oldest first.
 */
export interface RoundHistory {
  count: number;
  /**
   * @minItems 1
   */
  ends: {
    reason: Id;
    headRevision?: Id;
    writerRevision?: Id;
    durationMs?: number;
    targetRevision?: Id;
    writerDiff?: Digest;
  }[];
}
