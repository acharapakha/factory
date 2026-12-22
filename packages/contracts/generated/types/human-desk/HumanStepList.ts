import type { ProjectId } from "../common/ProjectId.ts";
import type { HumanStepSummary } from "../human-desk/HumanStepSummary.ts";

/**
 * Paged response of GET /v1/projects/{projectId}/human-steps: open or filtered human steps ordered with blocking steps first, then oldest, with an opaque cursor when more pages follow.
 */
export interface HumanStepList {
  projectId: ProjectId;
  /**
   * @maxItems 200
   */
  items: HumanStepSummary[];
  nextCursor?: string;
}
