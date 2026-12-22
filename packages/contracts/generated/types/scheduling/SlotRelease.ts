import type { Fence } from "../common/Fence.ts";
import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * Release the admission named by requestId under workflow control. Match its original fence and grant in storage even after interruption. Omit both reservationIds and generation to withdraw a pending request and release any racing grant.
 */
export interface SlotRelease {
  projectId: ProjectId;
  requestId: Id;
  runId: RunId;
  fence: Fence;
  /**
   * @minItems 1
   */
  reservationIds?: Id[];
  generation?: number;
  reason?: "wait" | "limit" | "turn_abandoned" | "interrupted" | "ended";
}
