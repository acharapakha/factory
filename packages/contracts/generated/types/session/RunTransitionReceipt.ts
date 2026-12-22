import type { Instant } from "../common/Instant.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * The committed run revision and timestamp of the recorded transition.
 */
export interface RunTransitionReceipt {
  runId: RunId;
  revision: number;
  recordedAt: Instant;
}
