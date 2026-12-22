import type { AssignmentId } from "../common/AssignmentId.ts";
import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * The item's recorded result for the ask and ladder step. A refused spawn carries no assignment.
 */
export interface SpawnResolvedSignal {
  projectId: ProjectId;
  askId: Id;
  ladderStep: 0 | 1 | 2 | 3;
  decisionRef: Id;
  assignmentId?: AssignmentId;
}
