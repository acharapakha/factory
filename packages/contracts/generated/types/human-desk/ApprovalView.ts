import type { Id } from "../common/Id.ts";
import type { Labels } from "../common/Labels.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { DeskAction } from "../human-desk/DeskAction.ts";
import type { ApprovalEvidenceBundle } from "../security/ApprovalEvidenceBundle.ts";
import type { ApprovalScope } from "../security/ApprovalScope.ts";

/**
 * One frozen scope and evidence bundle, with visible links to earlier and later approvals. Every step names the bundle operation. The bundle carries no aggregate digest or mapping from evidenceRefs to members. The producer must verify the canonical bundle against scope.evidenceDigest and resolve evidence membership before offering approval. stepUpRequired is about the owner, whose T3 approval requires step-up. A program with its own login sends none.
 */
export interface ApprovalView {
  projectId: ProjectId;
  entryId: Id;
  revision: Id;
  scope: ApprovalScope;
  state: "pending" | "approved" | "denied" | "expired" | "voided" | "consumed";
  bundle: ApprovalEvidenceBundle;
  title: string;
  consequences: {
    approve: string;
    deny: string;
    return?: string;
  };
  assessmentRef?: Id;
  stepUpRequired: boolean;
  actions: DeskAction[];
  withdrawal?: {
    eligible: boolean;
    reason?: "already_started";
    startedSteps: Id[];
  };
  voidCause?: "digest_changed" | "policy_tightened" | "revoked" | "item_cancelled" | "target_changed";
  previousApprovalId?: Id;
  successorApprovalId?: Id;
  labels: Labels;
  provenanceRef: Id;
  disclosureScopeRef: Id;
}
