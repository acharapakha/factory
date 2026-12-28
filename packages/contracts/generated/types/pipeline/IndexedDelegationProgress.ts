import type { AssignmentId } from "../common/AssignmentId.ts";
import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * Omit batch after a writer. After admission include the reserved counts and send proven ends in order. after counts child ends acknowledged in earlier batches of this round. Skips never count.
 */
export interface IndexedDelegationProgress {
  projectId: ProjectId;
  itemId: ItemId;
  traversalId: Id;
  assignmentId: AssignmentId;
  writerRunId: RunId;
  round: number;
  helpers: number;
  remainingMs: number;
  alone?: boolean;
  mode: "indexed";
  batch?: {
    after: number;
    /**
     * @maxItems 64
     */
    parts: {
      index: number;
      runId: RunId;
      outcome: "done" | "failed" | "time_up" | "cancelled" | "out_of_scope";
    }[];
  };
}
