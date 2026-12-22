import type { AttemptId } from "../common/AttemptId.ts";
import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";
import type { FenceReason } from "../session/FenceReason.ts";

/**
 * Advance the locked fence once per project and requestId. Verify the initiating transition and any predecessor link in storage. A repeated request returns the recorded fence. A different bump under the same ID conflicts.
 */
export type AttemptRequest =
  | {
      variant: "new_attempt";
      requestId: Id;
      projectId: ProjectId;
      runId: RunId;
      attemptId: AttemptId;
    }
  | {
      variant: "stop";
      requestId: Id;
      projectId: ProjectId;
      runId: RunId;
    }
  | {
      variant: "fence";
      requestId: Id;
      projectId: ProjectId;
      runId: RunId;
      fenceReason: FenceReason;
    }
  | {
      variant: "successor";
      requestId: Id;
      projectId: ProjectId;
      runId: RunId;
    };
