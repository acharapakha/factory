import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { Labels } from "../common/Labels.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * The stored summary of a finished run on a work item: its committed result for a completed run, or an outline for a failed, superseded or cancelled run. coversThrough records the per-project ledger feed position covered through the run's last turn commit so later entries can be listed after it.
 */
export interface WorkSummary {
  summaryId: Id;
  projectId: ProjectId;
  itemId: ItemId;
  runId: RunId;
  role: string;
  origin: "run_result" | "outline";
  text: string;
  coversThrough: number;
  createdAt: Instant;
  labels: Labels;
  provenanceRef: Id;
}
