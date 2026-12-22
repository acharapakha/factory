import type { Causation } from "../common/Causation.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * Records a run transition fact outside the checkpoint activities. Retries use (projectId, workflowId, effectSeq) to return the stored receipt. workflowId is run/<runId> for this run, without the project prefix Temporal uses in a shared namespace.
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
