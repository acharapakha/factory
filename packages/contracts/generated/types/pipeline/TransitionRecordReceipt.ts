import type { Instant } from "../common/Instant.ts";
import type { ItemId } from "../common/ItemId.ts";

/**
 * Result of pipeline.recordTransition.v1: the committed item revision and timestamp of the recorded transition.
 */
export interface TransitionRecordReceipt {
  itemId: ItemId;
  revision: number;
  recordedAt: Instant;
}
