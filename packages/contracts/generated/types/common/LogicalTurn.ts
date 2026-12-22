import type { AssignmentId } from "../common/AssignmentId.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { TurnSeq } from "../common/TurnSeq.ts";

/**
 * The authoritative identity of a turn. Run, attempt and generation are attributes of its execution, not part of it.
 */
export interface LogicalTurn {
  projectId: ProjectId;
  assignmentId: AssignmentId;
  logicalTurnSeq: TurnSeq;
}
