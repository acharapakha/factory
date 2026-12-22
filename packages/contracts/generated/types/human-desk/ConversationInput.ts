import type { Id } from "../common/Id.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * Omit runId to include all runs for the item. Page size defaults to 25.
 */
export interface ConversationInput {
  runId?: RunId;
  limit?: number;
  cursor?: string;
  snapshotId?: Id;
}
