import type { ItemId } from "../common/ItemId.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * The work item and, for a run conversation, its exact run.
 */
export interface DeskThread {
  itemId: ItemId;
  runId?: RunId;
}
