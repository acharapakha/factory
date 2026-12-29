import type { Id } from "../common/Id.ts";

/**
 * The number of completed rounds and up to ten of the latest ends, oldest first.
 */
export interface RoundHistory {
  count: number;
  /**
   * @minItems 1
   * @maxItems 10
   */
  ends: {
    reason: Id;
    headRevision?: Id;
  }[];
}
