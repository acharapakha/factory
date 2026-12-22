import type { Fence } from "../common/Fence.ts";
import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * Removes only the sandbox of the session identified by projectId, runId, its provisioning fence and sessionId. It is safe to repeat after a stop or a newer fence and preserves the journal and workspace.
 */
export interface TeardownRequest {
  projectId: ProjectId;
  runId: RunId;
  fence: Fence;
  sessionId: Id;
}
