import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";

/**
 * The result of approval.request.v1: the approval, the digest of the scope its response binds, and its state.
 */
export interface ApprovalRef {
  approvalId: Id;
  scopeDigest: Digest;
  state: "pending" | "approved" | "denied" | "expired" | "voided" | "consumed";
}
