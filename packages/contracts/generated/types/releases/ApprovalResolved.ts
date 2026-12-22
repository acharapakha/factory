import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";

/**
 * The signal releases.approvalResolved.v1: a promotion approval reached a final state, bound to the scope digest its response answered.
 */
export interface ApprovalResolved {
  approvalId: Id;
  scopeDigest: Digest;
  state: "approved" | "denied" | "expired" | "voided";
}
