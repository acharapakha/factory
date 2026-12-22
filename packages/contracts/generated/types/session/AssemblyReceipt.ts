import type { AssignmentId } from "../common/AssignmentId.ts";
import type { AttemptId } from "../common/AttemptId.ts";
import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * Provision once per fence (runId, attemptId and generation). Verify the stored receipt against the authenticated launch binding before preparing resources. Retry the same preparation on the granted host. Changed input for this fence conflicts. The ceiling reference identifies stored policy and grants no access. Verify the canonical digest of LaunchContent before use.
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
  launchContentDigest: Digest;
  authorityCeilingRef: Id;
}
