import type { AssignmentId } from "../common/AssignmentId.ts";
import type { AttemptId } from "../common/AttemptId.ts";
import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * The stored assembly for the requesting attempt and generation. Provision verifies the entire receipt against the authenticated launch binding before preparing resources. The ceiling reference identifies stored policy and grants no access.
 */
export interface AssemblyReceipt {
  projectId: ProjectId;
  assignmentId: AssignmentId;
  runId: RunId;
  attemptId: AttemptId;
  generation: number;
  sessionId: Id;
  provider: string;
  assemblyDigest: Digest;
  authorityCeilingRef: Id;
}
