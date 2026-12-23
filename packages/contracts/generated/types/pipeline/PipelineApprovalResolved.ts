import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * The signal pipeline.approvalResolved.v1: a work-item approval reached a final state, bound to the scope digest its response answered. voidCause is present if and only if state is voided (rule approval-void-cause in src/rules-ship.ts).
 */
export interface PipelineApprovalResolved {
  projectId: ProjectId;
  approvalId: Id;
  scopeDigest: Digest;
  state: "approved" | "denied" | "expired" | "voided";
  /**
   * The owner wants the work changed and tried again. Present only with state denied.
   */
  sentBack?: true;
  voidCause?: "digest_changed" | "policy_tightened" | "revoked" | "item_cancelled" | "target_changed";
}
