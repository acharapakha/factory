import {
  type AssignmentId,
  type AutomaticReturn,
  type AutomaticReturnRequest,
  type Digest,
  type Provenance,
  validateAutomaticReturn,
  validateAutomaticReturnRequest,
} from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { MAX_RETURNS } from "@acharapakha/factory-domain/policy";
import {
  type ProjectContext,
  type Reads,
  readApprovalResult,
  recordApproval,
  StorageRefusal,
} from "@acharapakha/factory-platform-db";
import { approvalPolicy } from "../approval-record.ts";

type Execution = {
  workflowId: number;
  runId: number;
  attempt: number;
  jobId: number;
  checkRunId: number;
  suiteId: number;
  appId: number;
};

export interface AutomaticFinding {
  assignmentId: AssignmentId;
  digest: Digest;
  size: number;
  provenance: Provenance;
  classification: "single_failure" | "repeated_failure";
  failed: Execution;
  /** Absent if the job never ran on the base commit. */
  passed?: Execution;
  stepNumber: number;
}

/** Only the broker can interpret its stored attempt. Match the denied attempt and the evidence gathered for it. */
type Verify = (
  read: Reads,
  body: unknown,
  request: AutomaticReturnRequest,
) => Promise<
  | {
      repo: { owner: string; name: string };
      branch: string;
      baseBranch: string;
      baseRevision: string;
      headRevision: string;
      prNumber: number;
      representationDigest: Digest;
      publicVisibility?: boolean;
    }
  | "ci_joined_head_unsupported"
  | null
>;

function identity(ctx: ProjectContext, request: AutomaticReturnRequest) {
  if (!validateAutomaticReturnRequest(request) || request.projectId !== ctx.projectId)
    throw new StorageRefusal("invalid_request", "automatic return");
  const ref = digest(["automatic_return", request.itemId, request.traversalId]);
  const activity = {
    workflowId: `automatic-return/${ref}`,
    effectSeq: 0,
    operation: "approval.automaticReturn",
    input: { ...request },
  };
  return { ref, activity };
}

function answer(ref: string, result: unknown) {
  if (typeof result === "number" && Number.isSafeInteger(result) && result > 0)
    return { variant: "returned", ref, number: result } as const;
  if (result === "exhausted") return { variant: "exhausted" } as const;
  const refusal = { variant: "ineligible", reason: result };
  if (validateAutomaticReturn(refusal)) return refusal;
  throw new Error("Invalid stored automatic return");
}

/** Look before fetching evidence. A different request for the same traversal conflicts. */
export async function readAutomaticReturn(ctx: ProjectContext, request: AutomaticReturnRequest) {
  const { ref, activity } = identity(ctx, request);
  const result = await readApprovalResult(ctx, activity);
  return result === undefined ? null : answer(ref, result);
}

/** A late delivery with a usable log must not reverse a refusal that the workflow already received. */
export async function declineAutomaticReturn(
  ctx: ProjectContext,
  request: AutomaticReturnRequest,
  reason: Extract<AutomaticReturn, { variant: "ineligible" }>["reason"],
) {
  const { ref, activity } = identity(ctx, request);
  const result = await recordApproval(ctx, activity, approvalPolicy, async () => ({ result: reason }));
  return answer(ref, result);
}

// Keep only execution identifiers. The extract belongs in the artifact store alone.
function execution({ workflowId, runId, attempt, jobId, checkRunId, suiteId, appId }: Execution) {
  const ids = { workflowId, runId, attempt, jobId, checkRunId, suiteId, appId };
  if (!Object.values(ids).every((n) => Number.isSafeInteger(n) && n > 0))
    throw new StorageRefusal("invalid_request", "check execution");
  return ids;
}

/** The scanned finding is already in the project's file store. Verify on the locked operation, without outside I/O. */
export async function recordAutomaticReturn(
  ctx: ProjectContext,
  request: AutomaticReturnRequest,
  finding: AutomaticFinding,
  verify: Verify,
) {
  const { ref, activity } = identity(ctx, request);
  const saved = structuredClone(finding);
  const result = await recordApproval(ctx, activity, approvalPolicy, async ({ area }) => {
    const { provenance, size, digest, assignmentId, classification, stepNumber } = saved;
    const { labels, provenanceId } = provenance;
    if (
      provenance.sourceObjectId !== assignmentId ||
      !labels.uSources.includes(provenanceId) ||
      (labels.sensitive && !labels.sSources.includes(provenanceId)) ||
      !Number.isSafeInteger(stepNumber) ||
      stepNumber < 1 ||
      !(classification === "single_failure" || classification === "repeated_failure")
    )
      throw new StorageRefusal("invalid_request", "automatic finding");
    return area.automaticReturn(activity.input, ref, MAX_RETURNS, { provenance, size, digest }, async (read, body) => {
      const [assessment] = await read.shipRecords("assessment", activity.input.approvalId);
      if (
        !assessment ||
        typeof assessment !== "object" ||
        !("mayReturn" in assessment) ||
        assessment.mayReturn !== true
      )
        return null;
      const proof = await verify(read, body, activity.input);
      if (proof === "ci_joined_head_unsupported") return proof;
      if (!proof || (!labels.sensitive && proof.publicVisibility !== true)) return null;
      const {
        repo: { owner, name },
        branch,
        baseBranch,
        baseRevision,
        headRevision,
        prNumber,
        representationDigest,
      } = proof;
      return {
        repo: { owner, name },
        branch,
        baseBranch,
        baseRevision,
        headRevision,
        prNumber,
        representationDigest,
        classification,
        stepNumber,
        failed: execution(saved.failed),
        ...(saved.passed && { passed: execution(saved.passed) }),
      };
    });
  });
  return answer(ref, result);
}
