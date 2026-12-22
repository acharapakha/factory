import type { AssignmentId } from "../common/AssignmentId.ts";
import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * The input of releases.resolveRuntime.v1: one runtime selection at a stage or session boundary, against the item's manifest. A session selection names its assignment.
 */
export interface ResolutionScope {
  projectId: ProjectId;
  itemId: ItemId;
  traversalId: Id;
  itemManifestRef: Id;
  boundary: "stage" | "session";
  assignmentId?: AssignmentId;
}
