import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";

/**
 * A command the reader may offer after review. Availability grants no authority. Include the operation's required revision or digest. AnswerAsk targets the question's pipeline and uses the question entry revision. Withdrawal never requires step-up.
 */
export interface DeskAction {
  operationId:
    | "AskDesk"
    | "AnswerAsk"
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
