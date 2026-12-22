import type { AssignmentId } from "../common/AssignmentId.ts";
import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * A final decision for the approval awaited by a run. Only a void carries a cause.
 */
export interface SessionApprovalResolved {
  projectId: ProjectId;
  assignmentId: AssignmentId;
  runId: RunId;
  approvalId: Id;
  state: "approved" | "denied" | "expired" | "voided";
  voidCause?: "digest_changed" | "policy_tightened" | "revoked" | "item_cancelled" | "target_changed";
}
