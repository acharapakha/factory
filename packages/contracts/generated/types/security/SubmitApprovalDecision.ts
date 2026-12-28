import type { Digest } from "../common/Digest.ts";

/**
 * Answer the reviewed scope. The server supplies authority and citation. T3 approval requires both Factory-Challenge-Id and Factory-Step-Up in headers only.
 */
export interface SubmitApprovalDecision {
  expectedDigest: Digest;
  decision: "approve" | "deny";
  note?: string;
  /**
   * A program approving a critical gate names each distinct rule it checked on this digest.
   *
   * @minItems 1
   * @maxItems 64
   */
  checked?: string[];
}
