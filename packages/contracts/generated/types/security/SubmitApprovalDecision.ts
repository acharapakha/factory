import type { Digest } from "../common/Digest.ts";

/**
 * Answer the reviewed scope. The server supplies authority, citation and proof.
 */
export interface SubmitApprovalDecision {
  expectedDigest: Digest;
  decision: "approve" | "deny";
  note?: string;
}
