import type { AttemptId } from "../common/AttemptId.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";
import type { FenceReason } from "../session/FenceReason.ts";

/**
 * The input of session.fenceAttempt.v1: advance a run's fence for a new attempt, a stop, an outside fence (with its reason) or a successor. The run token the bump mints stays out of workflow history.
 */
export type AttemptRequest =
  | {
      variant: "new_attempt";
      projectId: ProjectId;
      runId: RunId;
      attemptId: AttemptId;
    }
  | {
      variant: "stop";
      projectId: ProjectId;
      runId: RunId;
    }
  | {
      variant: "fence";
      projectId: ProjectId;
      runId: RunId;
      fenceReason: FenceReason;
    }
  | {
      variant: "successor";
      projectId: ProjectId;
      runId: RunId;
    };
