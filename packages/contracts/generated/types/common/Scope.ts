import type { AssignmentId } from "../common/AssignmentId.ts";
import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * The project scope of a record; the project is mandatory, the narrower levels are optional.
 */
export interface Scope {
  projectId: ProjectId;
  itemId?: ItemId;
  traversalId?: Id;
  assignmentId?: AssignmentId;
  runId?: RunId;
  sessionId?: Id;
}
