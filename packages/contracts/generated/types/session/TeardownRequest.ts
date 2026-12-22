import type { AssignmentId } from "../common/AssignmentId.ts";
import type { Fence } from "../common/Fence.ts";
import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * Removes only the sandbox for projectId, runId, assignmentId and sessionId. The provisioning fence must name the same run. Teardown is safe to repeat after a stop or a newer fence and preserves the journal and workspace.
 */
export interface TeardownRequest {
  projectId: ProjectId;
  runId: RunId;
  assignmentId: AssignmentId;
  fence: Fence;
  sessionId: Id;
}
