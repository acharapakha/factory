import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";

/**
 * The committed fact, remaining waiters notified and number of previously unjudged reports marked late_report at close. Later reports are marked late by the route under the same lock and never change this receipt.
 */
export interface RecordStepReceipt {
  stepId: Id;
  factRef: Id;
  notifiedWaiters: number;
  lateReports: number;
  recordedAt: Instant;
}
