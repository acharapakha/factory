import type { Id } from "../common/Id.ts";

/**
 * Stage ordered parts of one change. Each helper uses a separate run and counts against the item's limits. Finish the turn after committing current work. A fresh writer run follows the decision and any helpers.
 */
export interface DelegateInput {
  requestHandle?: Id;
  /**
   * @minItems 1
   * @maxItems 64
   */
  parts: {
    objective: string;
    /**
     * Disjoint literal repository-relative roots. A trailing /** also denotes the whole subtree.
     *
     * @minItems 1
     * @maxItems 64
     */
    paths: string[];
    /**
     * Zero-based indexes of earlier parts whose success this part requires.
     *
     * @maxItems 63
     */
    dependsOn?: number[];
  }[];
}
