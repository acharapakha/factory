import type { Causation } from "../common/Causation.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Input to pipeline.recordTransition.v1: record one state transition of a work item with its causation.
 */
export interface TransitionRecordRequest {
  projectId: ProjectId;
  itemId: ItemId;
  fromState: string;
  toState: string;
  causation: Causation;
}
