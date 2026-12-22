import type { Id } from "../common/Id.ts";

/**
 * Look up an existing approval for a proposal visible to the caller.
 */
export interface RequestApprovalInput {
  proposalId: Id;
}
