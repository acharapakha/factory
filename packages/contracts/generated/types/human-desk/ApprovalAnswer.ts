import type { PipelineApprovalResolved } from "../pipeline/PipelineApprovalResolved.ts";

/**
 * The stored answer to an approval, in the words of the signal that tells of it. That signal can be late or lost, and this answer can't.
 */
export type ApprovalAnswer =
  | {
      variant: "none";
    }
  | {
      variant: "resolved";
      resolved: PipelineApprovalResolved;
    };
