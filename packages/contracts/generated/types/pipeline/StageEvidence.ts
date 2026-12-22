import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Named references verified for this producing traversal. Control binds each output to its stored artifact and revision and each passed checkpoint to its recorded decision or verification. For the ship stage, acceptedRevisionRef names the stored revision returned by gate.recordAccepted.v1. Control verifies it against the completed operation for this traversal. An empty list is valid only when the stage has no corresponding requirements.
 */
export interface StageEvidence {
  projectId: ProjectId;
  itemId: ItemId;
  traversalId: Id;
  stageId: string;
  assessmentRef: Id;
  acceptedRevisionRef?: Id;
  outputs: {
    outputId: string;
    outputRef: Id;
  }[];
  checkpoints: {
    checkpointId: string;
    evidenceRef: Id;
  }[];
}
