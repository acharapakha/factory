import type { AssignmentId } from "../common/AssignmentId.ts";
import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * After a writer or one of its helpers closes. The published writer request identifies the decision and the part index identifies its end. Only a closing writer can select the final change.
 */
export interface DelegationProgress {
  projectId: ProjectId;
  itemId: ItemId;
  traversalId: Id;
  assignmentId: AssignmentId;
  writerRunId: RunId;
  profileId?: Id;
  round: number;
  helpers: number;
  remainingMs: number;
  alone?: boolean;
  part?: {
    index: number;
    runId: RunId;
    outcome: "done" | "failed" | "time_up" | "cancelled" | "out_of_scope";
  };
}
