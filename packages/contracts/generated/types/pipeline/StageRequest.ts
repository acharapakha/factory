import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { UntrustedReproduction } from "../session/UntrustedReproduction.ts";

/**
 * Select a recorded stage traversal. Control verifies the stage and reads its pinned definition, current route and committed results. Reuse the requestId within the project for the first answer. A new assessment or a plan after rework needs a new requestId. After shipping, pass the recorded revisionRef as acceptedRevisionRef for assessment. Verify it against the pinned ship gate and completed operation before returning a pass. Omit it when planning.
 */
export interface StageRequest {
  projectId: ProjectId;
  itemId: ItemId;
  traversalId: Id;
  stageId: string;
  requestId: Id;
  untrustedReproduction?: UntrustedReproduction;
  acceptedRevisionRef?: Id;
  /**
   * Verify the independent review, or wait for publication of the report approved in this traversal.
   */
  planCheck?: "review" | "publication";
}
