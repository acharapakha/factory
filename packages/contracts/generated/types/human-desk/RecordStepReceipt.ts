import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";

/**
 * Result of humanDesk.recordStep.v1: the recorded fact reference, the count of waiters notified, and the commit timestamp.
 */
export interface RecordStepReceipt {
  stepId: Id;
  factRef: Id;
  notifiedWaiters: number;
  recordedAt: Instant;
}
