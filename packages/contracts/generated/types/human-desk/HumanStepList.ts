import type { HumanStepSummary } from "../human-desk/HumanStepSummary.ts";

/**
 * Response of GET /v1/projects/{projectId}/human-steps: open or filtered human steps ordered with blocking steps first, then oldest.
 */
export interface HumanStepList {
  /**
   * @maxItems 200
   */
  items: HumanStepSummary[];
}
