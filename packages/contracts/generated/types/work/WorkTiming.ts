import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Elapsed time for one item. The buckets divide totalMs without overlap. Model time is estimated. Other includes time that cannot be attributed. When coverage is none, no timing was recorded.
 */
export interface WorkTiming {
  projectId: ProjectId;
  itemId: ItemId;
  totalMs: number;
  slotMs: number;
  approvalMs: number;
  preparationMs: number;
  modelMs: number;
  toolMs: number;
  ciMs: number;
  otherMs: number;
  toolCalls: number;
  coverage: "none" | "partial" | "complete";
  gaps: ("clock" | "missing_sample" | "incomplete" | "conflict" | "ambiguous_lineage")[];
}
