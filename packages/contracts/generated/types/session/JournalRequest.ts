import type { Fence } from "../common/Fence.ts";
import type { LogicalTurn } from "../common/LogicalTurn.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * The input of session.readJournal.v1 (host): read the runner's journal of one logical turn under the current fence.
 */
export interface JournalRequest {
  projectId: ProjectId;
  runId: RunId;
  logicalTurn: LogicalTurn;
  fence: Fence;
}
