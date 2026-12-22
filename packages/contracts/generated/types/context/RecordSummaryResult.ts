import type { Id } from "../common/Id.ts";

/**
 * Result of context.recordSummary.v1: the ID of the recorded work summary.
 */
export interface RecordSummaryResult {
  summaryId: Id;
}
