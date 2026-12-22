import type { CommandId } from "../common/CommandId.ts";
import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";

/**
 * An approver's decision. expectedDigest is the scopeDigest the approver saw; a mismatch is rejected.
 */
export interface ApprovalResponse {
  commandId: CommandId;
  approvalId: Id;
  expectedDigest: Digest;
  decision: "approve" | "deny";
  citationRef?: Id;
  stepUpEvidenceRef?: Id;
}
