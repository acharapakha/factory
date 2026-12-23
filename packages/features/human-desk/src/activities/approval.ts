import { isDeepStrictEqual } from "node:util";
import {
  ActivityContractError,
  type ActorRef,
  type ApprovalEvidenceBundle,
  type ApprovalRef,
  type ApprovalScope,
  type Digest,
  type GateAssessment,
  implementActivity,
  type PipelineApprovalResolved,
  type PolicyApprovalRequest,
} from "@acharapakha/factory-contracts";
import type { Clock } from "@acharapakha/factory-contracts/kernel";
import { type ProjectContext, readApproval, readEffect, recordApproval } from "@acharapakha/factory-platform-db";
import { approvalFact, approvalPolicy } from "../approval-record.ts";

/** What the gate stored with its assessment. */
export interface ApprovalReview {
  readonly assessment: GateAssessment;
  readonly bundle: ApprovalEvidenceBundle;
  readonly approvalScope: ApprovalScope;
  readonly bindingDigest: Digest;
}

export interface ApprovalRequestDeps {
  /** The project as this service may open it. */
  context(projectId: string): Promise<ProjectContext>;
  /** The gate's own record, never what the workflow says about it. */
  review(projectId: string, assessmentRef: string): Promise<ApprovalReview | null>;
  readonly actor: ActorRef;
  readonly servingBuild: string;
  readonly clock: Clock;
}

const NAME = "approval.request.v1";
function refuse(reason: string): never {
  throw new ActivityContractError("invalid_request", NAME, [reason]);
}
/** Storage refusals that another attempt cannot change. Every other error is retried. */
const FINAL = new Set(["IDEMPOTENCY_CONFLICT", "Invalid approval", "Invalid predecessor or duplicate approval"]);

async function request(deps: ApprovalRequestDeps, input: PolicyApprovalRequest): Promise<ApprovalRef> {
  if (input.variant !== "open") return refuse("a step cannot be attached to an open approval");
  const { scope, approvalScope, authorizationRef, proposalRef } = input;
  const { projectId, itemId, runId, assignmentId } = scope;
  if (!itemId || runId || assignmentId) return refuse("only a work item can wait for an approval");
  if (approvalScope.kind !== "gate" || approvalScope.riskTier !== "T3") return refuse("not a gate approval");
  const { approvalId, scopeDigest } = approvalScope;
  const ctx = await deps.context(projectId);

  // A repeat is answered from what is stored: the operation may have moved on since.
  const stored = await readApproval(ctx, approvalId);
  if (stored) {
    const same =
      isDeepStrictEqual(stored.state.scope, approvalScope) &&
      isDeepStrictEqual(stored.waiter, { kind: "item", itemId });
    return same ? { approvalId, scopeDigest, state: stored.state.tag } : refuse("the approval ID is taken");
  }

  const review = await deps.review(projectId, authorizationRef);
  if (!review) return refuse("unknown assessment");
  const { assessment, bundle, bindingDigest } = review;
  if (
    assessment.verdict !== "owner_required" ||
    !isDeepStrictEqual(assessment.scope, scope) ||
    !isDeepStrictEqual(review.approvalScope, approvalScope)
  )
    return refuse("the assessment asks for another approval");
  const effect = await readEffect(ctx, proposalRef);
  if (
    effect?.state !== "planned" ||
    effect.bindingDigest !== bindingDigest ||
    effect.proposal.operationKey !== assessment.operationKey ||
    !isDeepStrictEqual(effect.proposal.scope, scope)
  )
    return refuse("the operation is not the one that was assessed");

  // Only a voided approval is replaced. One that was used up stands on its own.
  const { previousApprovalId } = assessment;
  const previous = previousApprovalId === undefined ? null : await readApproval(ctx, previousApprovalId);
  const { actor, servingBuild } = deps;
  const correlationId = authorizationRef;
  try {
    await recordApproval(
      ctx,
      {
        workflowId: `approval/${approvalId}`,
        effectSeq: 0,
        operation: NAME,
        input: { scopeDigest, authorizationRef, proposalRef, itemId },
      },
      approvalPolicy,
      async ({ area, labelCursor }) => {
        await area.open({
          scope: approvalScope,
          bindingDigest,
          bundle,
          waiter: { kind: "item", itemId },
          ...(previousApprovalId !== undefined && previous?.state.tag === "voided" ? { previousApprovalId } : {}),
        });
        const fact = approvalFact({
          approvalId,
          itemId,
          scopeDigest,
          state: "requested",
          labels: bundle.labels,
          actor,
          servingBuild,
          at: new Date(deps.clock.now()).toISOString(),
          causation: { variant: "operation", operationId: proposalRef, correlationId },
          labelCursor: await labelCursor(),
        });
        return { result: approvalId, entries: [fact] };
      },
    );
  } catch (error) {
    if (error instanceof Error && FINAL.has(error.message)) return refuse(error.message);
    throw error;
  }
  return { approvalId, scopeDigest, state: "pending" };
}

export function approvalActivities(deps: ApprovalRequestDeps) {
  return [implementActivity(NAME, (input) => request(deps, input))] as const;
}

/** Withdraws an approval that no step has used up. The waiting item gets the signal from the same transaction. */
export async function voidApproval(
  ctx: ProjectContext,
  approvalId: string,
  cause: NonNullable<PipelineApprovalResolved["voidCause"]>,
) {
  await recordApproval(
    ctx,
    { workflowId: `approval/${approvalId}`, effectSeq: 1, operation: "approval.void", input: { cause } },
    approvalPolicy,
    async ({ area }) => ({ result: await area.close(approvalId, cause) }),
  );
}
