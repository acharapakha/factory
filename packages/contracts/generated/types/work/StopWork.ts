import type { RunId } from "../common/RunId.ts";

/**
 * Stop one run without waiting for a revision refresh.
 */
export interface StopWork {
  runId: RunId;
}
