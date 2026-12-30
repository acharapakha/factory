import {
  type AssignmentId,
  type Digest,
  type Provenance,
  type ReviewReturnRequest,
  type RunId,
  validateDigest,
  validateId,
  validateReviewReturnRequest,
} from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { joinLabels } from "@acharapakha/factory-domain/policy";
import {
  type ProjectContext,
  type Reads,
  readApprovalResult,
  recordApproval,
  StorageRefusal,
} from "@acharapakha/factory-platform-db";
import { approvalPolicy } from "../approval-record.ts";

export type { ReviewReturnRequest } from "@acharapakha/factory-contracts";

export interface ReviewFinding {
  headRevision: string;
  diffDigest: Digest;
  assignmentId: AssignmentId;
  digest: Digest;
  size: number;
  provenance: Provenance;
  objections: readonly string[];
}

function identity(ctx: ProjectContext, request: ReviewReturnRequest) {
  if (request.projectId !== ctx.projectId || !validateReviewReturnRequest(request))
    throw new StorageRefusal("invalid_request", "review return");
  const ref = digest(["review_return", request.itemId, request.traversalId]);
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
  if (result === "not_needed") return { variant: "not_needed" } as const;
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

/** A later delivery must not turn a refusal already given to the workflow into a return. */
export async function declineReviewReturn(ctx: ProjectContext, request: ReviewReturnRequest) {
  const { ref, activity } = identity(ctx, request);
  const result = await recordApproval(ctx, activity, approvalPolicy, async () => ({ result: "not_needed" }));
  return answer(ref, result);
}

/** Verify the scanned finding against the locked item and identify the run whose labels it must keep. */
export async function recordReviewReturn(
  ctx: ProjectContext,
  request: ReviewReturnRequest,
  finding: ReviewFinding,
  verify: (read: Reads, input: ReviewReturnRequest) => Promise<RunId | null>,
) {
  const { ref, activity } = identity(ctx, request);
  const saved = structuredClone(finding);
  if (!validateId(saved.headRevision) || !validateDigest(saved.diffDigest))
    throw new StorageRefusal("invalid_request", "review finding");
  const result = await recordApproval(ctx, activity, approvalPolicy, ({ area }) =>
    area.reviewReturn(activity.input, ref, saved, (read) => verify(read, activity.input), joinLabels),
  );
  return answer(ref, result);
}
