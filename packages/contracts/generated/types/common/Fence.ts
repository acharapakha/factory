import type { AttemptId } from "../common/AttemptId.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * An attempt fence. A mutation under a fence that is not the current one is rejected with attempt_superseded.
 */
export interface Fence {
  runId: RunId;
  attemptId: AttemptId;
  generation: number;
}
