import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * The input of intake.admitLinked.v1: admit one node of a verified publication as an intake once its blockers close. The intake ID keeps a repeated admission one admission.
 */
export interface LinkedIntakeRequest {
  projectId: ProjectId;
  publicationId: Id;
  nodeId: Id;
  intakeId: Id;
  sourceItemId?: ItemId;
}
