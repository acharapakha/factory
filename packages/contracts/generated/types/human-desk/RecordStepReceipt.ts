import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";

/**
 * The committed fact, number of remaining waiters notified and time of closure. Later reports never change this receipt.
 */
export interface RecordStepReceipt {
  stepId: Id;
  factRef: Id;
  notifiedWaiters: number;
  recordedAt: Instant;
}
