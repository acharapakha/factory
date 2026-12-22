import type { Causation } from "../common/Causation.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { StageEvidence } from "../pipeline/StageEvidence.ts";

/**
 * Record one transition per (projectId, workflowId, effectSeq). Return the stored receipt on retry. Supply commandKey for an owner Update so control can resolve the stored command and its causation. Otherwise supply non-command causation. Verify the source and the current route before committing the fact, projection and named evidence together. A running stage exit records its assessment even if the item stays running. Delivery requires the final assessment and all earlier required outputs and checkpoints on this route. For delivery, failure or cancellation, enqueue the stored outcome for every registered waiter in the same transaction. An omitted or unsuccessful disposition ends that wait unresolved.
 */
export interface TransitionRecordRequest {
  projectId: ProjectId;
  itemId: ItemId;
  workflowId: string;
  effectSeq: number;
  fromState: string;
  toState: string;
  commandKey?: string;
  causation?: Causation;
  stageEvidence?: StageEvidence;
}
