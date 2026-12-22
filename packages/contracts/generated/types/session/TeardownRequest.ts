import type { AssignmentId } from "../common/AssignmentId.ts";
import type { Fence } from "../common/Fence.ts";
import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * Run under workflow control on the original provisioning host, even without an active slot or attempt. Verify the provisioning fence and remove only its sandbox for this project, run, assignment and session. Teardown is safe to repeat after a stop or a newer fence and preserves the journal and workspace.
 */
export interface TeardownRequest {
  projectId: ProjectId;
  runId: RunId;
  assignmentId: AssignmentId;
  fence: Fence;
  sessionId: Id;
}
