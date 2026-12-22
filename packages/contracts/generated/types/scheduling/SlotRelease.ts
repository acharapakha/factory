import type { Fence } from "../common/Fence.ts";
import type { Id } from "../common/Id.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * The input of scheduling.release.v1: release a run's reservations at the generation they were granted, on any exit from a slot-holding state.
 */
export interface SlotRelease {
  runId: RunId;
  fence: Fence;
  /**
   * @minItems 1
   */
  reservationIds: Id[];
  generation: number;
  reason?: "wait" | "limit" | "turn_abandoned" | "interrupted" | "ended";
}
