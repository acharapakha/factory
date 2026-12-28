import {
  type AssignmentId,
  type Digest,
  type Provenance,
  type StageRequest,
  validateDigest,
  validateId,
  validateStageRequest,
} from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { MAX_RETURNS } from "@acharapakha/factory-domain/policy";
import {
  type ProjectContext,
  readApprovalResult,
  recordApproval,
  StorageRefusal,
} from "@acharapakha/factory-platform-db";
import { approvalPolicy } from "../approval-record.ts";

export interface ReviewReturnRequest
  extends Pick<StageRequest, "projectId" | "itemId" | "stageId" | "traversalId" | "requestId"> {
  approvalId: string;
  headRevision: string;
  diffDigest: Digest;
}

export interface ReviewFinding {
  assignmentId: AssignmentId;
  digest: Digest;
  size: number;
  provenance: Provenance;
}

function identity(ctx: ProjectContext, request: ReviewReturnRequest) {
  const { approvalId, headRevision, diffDigest, ...stage } = request;
  if (
    stage.projectId !== ctx.projectId ||
    !validateStageRequest(stage) ||
    !validateId(approvalId) ||
    !validateId(headRevision) ||
    !validateDigest(diffDigest)
  )
    throw new StorageRefusal("invalid_request", "review return");
  const ref = digest(["review_return", stage.itemId, stage.traversalId]);
  const activity = {
    workflowId: `review-return/${ref}`,
    effectSeq: 0,
    operation: "approval.reviewReturn",
    input: { ...request },
  };
  return { ref, activity };
}

function answer(ref: string, result: unknown) {
  if (typeof result === "number" && Number.isSafeInteger(result) && result > 0)
    return { variant: "returned", ref, number: result } as const;
  if (result === "exhausted") return { variant: "exhausted" } as const;
  if (result === "stale_revision" || result === "approval_conflict" || result === "invalid_request")
    return { variant: "ineligible", reason: result } as const;
  throw new Error("Invalid stored review return");
}

/** Look before gathering the finding, even when the item has since moved on. */
export async function readReviewReturn(ctx: ProjectContext, request: ReviewReturnRequest) {
  const { ref, activity } = identity(ctx, request);
  const result = await readApprovalResult(ctx, activity);
  return result === undefined ? null : answer(ref, result);
}

/** The scanned finding is already in the project's file store. */
export async function recordReviewReturn(ctx: ProjectContext, request: ReviewReturnRequest, finding: ReviewFinding) {
  const { ref, activity } = identity(ctx, request);
  const saved = structuredClone(finding);
  const result = await recordApproval(ctx, activity, approvalPolicy, ({ area }) =>
    area.reviewReturn(activity.input, ref, MAX_RETURNS, saved),
  );
  return answer(ref, result);
}
