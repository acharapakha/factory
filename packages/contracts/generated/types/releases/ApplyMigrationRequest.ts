import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * On the successor execution after reading the transfer, apply the check recorded at checkEffectSeq for this project and workflow. Verify the stage boundary, next stage, actual build, tested plan, authorization and evidence obligations from storage. Park if any check fails. Replay the first answer for (projectId, workflowId, effectSeq) without applying the migration twice. Supply the last closed traversal as boundaryTraversalId. Omit it only before the first stage.
 */
export interface ApplyMigrationRequest {
  projectId: ProjectId;
  itemId: ItemId;
  workflowId: string;
  effectSeq: number;
  checkEffectSeq: number;
  boundaryTraversalId?: Id;
  nextStage: string;
}
