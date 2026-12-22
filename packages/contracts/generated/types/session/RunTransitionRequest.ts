import type { Causation } from "../common/Causation.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * Records a run transition fact outside the checkpoint activities. Retrying the same transition with the same workflowId and effectSeq returns the stored receipt.
 */
export interface RunTransitionRequest {
  projectId: ProjectId;
  runId: RunId;
  workflowId: string;
  effectSeq: number;
  fromState: string;
  toState: string;
  causation: Causation;
}
