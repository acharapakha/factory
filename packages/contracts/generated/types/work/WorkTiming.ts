import type { Instant } from "../common/Instant.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { ItemStatus } from "../work/ItemStatus.ts";

/**
 * Elapsed time and item status from one snapshot. Measure from intake to delivery, failure or cancellation, or to the snapshot while running. If the end was never recorded, endedAt, totalMs and the other bucket's ms are null. With no coverage, all elapsed time is unattributed.
 */
export interface WorkTiming {
  projectId: ProjectId;
  itemId: ItemId;
  startedAt: Instant;
  /**
   * Null while running or when the end time is unknown.
   */
  endedAt: string | null;
  status: ItemStatus;
  totalMs: number | null;
  /**
   * The buckets divide totalMs without overlap. Each kind occurs at most once. Model time is estimated. Count unfamiliar kinds as other.
   */
  buckets: {
    kind: "slot" | "approval" | "preparation" | "model" | "tool" | "ci" | "other" | (string & {});
    ms: number | null;
  }[];
  toolCalls: number;
  coverage: "none" | "partial" | "complete";
  gaps: ("clock" | "missing_sample" | "incomplete" | "conflict" | "ambiguous_lineage")[];
}
