import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";

/**
 * A command the reader may offer after review. Availability grants no authority.
 */
export interface DeskAction {
  operationId:
    | "AskDesk"
    | "DiscardDraft"
    | "SubmitSteer"
    | "PauseWork"
    | "StopWork"
    | "ResumeWork"
    | "CancelWork"
    | "IssueApprovalChallenge"
    | "SubmitApprovalDecision"
    | "WithdrawApproval"
    | "HumanReport";
  targetId: Id;
  expectedRevision?: Id;
  expectedDigest?: Digest;
  stepUpRequired: boolean;
}
