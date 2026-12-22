import type { AssignmentId } from "../common/AssignmentId.ts";
import type { Fence } from "../common/Fence.ts";
import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * Queue or grant one admission per project and requestId. Recheck the assignment, profile, account quota, live fence and capacity atomically. Repeated polls use the same request. A changed request conflicts.
 */
export interface AdmissionRequest {
  projectId: ProjectId;
  requestId: Id;
  runId: RunId;
  assignmentId: AssignmentId;
  fence: Fence;
  profileId: Id;
}
