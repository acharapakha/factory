import type { AttemptId } from "../common/AttemptId.ts";
import type { Fence } from "../common/Fence.ts";
import type { LogicalTurn } from "../common/LogicalTurn.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * Read only the named attempt of this turn under the current fence. Verify prior provenance in the authenticated host binding. Missing means absent. Reject corrupt or inaccessible journals.
 */
export interface JournalRequest {
  projectId: ProjectId;
  runId: RunId;
  logicalTurn: LogicalTurn;
  originalAttemptId: AttemptId;
  originalGeneration?: number;
  fence: Fence;
}
