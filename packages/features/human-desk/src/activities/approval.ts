import { isDeepStrictEqual } from "node:util";
import {
  ActivityContractError,
  type ActorRef,
  type ApprovalRef,
  implementActivity,
  type PipelineApprovalResolved,
  type PolicyApprovalRequest,
  validateApprovalEvidenceBundle,
  validateDigest,
  validateGateAssessment,
} from "@acharapakha/factory-contracts";
import type { Clock } from "@acharapakha/factory-contracts/kernel";
import {
  listOpenApprovals,
  type ProjectContext,
  readTogether,
  recordApproval,
  StorageError,
} from "@acharapakha/factory-platform-db";
import { approvalFact, approvalPolicy } from "../approval-record.ts";

export interface ApprovalRequestDeps {
  /** The project as this service may open it. */
  context(projectId: string): Promise<ProjectContext>;
  readonly actor: ActorRef;
  readonly servingBuild: string;
  readonly clock: Clock;
}

const NAME = "approval.request.v1";
function refuse(reason: string): never {
  throw new ActivityContractError("invalid_request", NAME, [reason]);
}

/** The gate's own record of its assessment, never what the workflow says about it. */
function reviewOf(body: unknown) {
  if (typeof body !== "object" || body === null) return null;
  if (!("assessment" in body && "bundle" in body && "bindingDigest" in body && "approvalScope" in body)) return null;
  const { assessment, bundle, bindingDigest, approvalScope } = body;
  return validateGateAssessment(assessment) && validateApprovalEvidenceBundle(bundle) && validateDigest(bindingDigest)
    ? { assessment, bundle, bindingDigest, approvalScope }
    : null;
}

async function request(deps: ApprovalRequestDeps, input: PolicyApprovalRequest): Promise<ApprovalRef> {
  if (input.variant !== "open") return refuse("a step cannot be attached to an open approval");
  const { scope, approvalScope, authorizationRef, proposalRef } = input;
  const { projectId, itemId, runId, assignmentId } = scope;
  if (!itemId || runId || assignmentId) return refuse("only a work item can wait for an approval");
  if (approvalScope.kind !== "gate" || approvalScope.riskTier !== "T3") return refuse("not a gate approval");
  const { approvalId, scopeDigest } = approvalScope;
  const ctx = await deps.context(projectId);

  const { stored, review, effect, previous } = await readTogether(ctx, async (read) => {
    const record = reviewOf((await read.shipRecord("assessment", authorizationRef))?.body);
    const before = record?.assessment.previousApprovalId;
    return {
      stored: await read.approval(approvalId),
      review: record,
      effect: await read.effect(proposalRef),
      previous: before === undefined ? null : await read.approval(before),
    };
  });
  // A repeat is answered from what is stored: the operation may have moved on since.
  if (stored) {
    const same =
      isDeepStrictEqual(stored.state.scope, approvalScope) &&
      isDeepStrictEqual(stored.waiter, { kind: "item", itemId });
    return same ? { approvalId, scopeDigest, state: stored.state.tag } : refuse("the approval ID is taken");
  }
  if (!review) return refuse("unknown assessment");
  const { assessment, bundle, bindingDigest } = review;
  if (
    assessment.verdict !== "owner_required" ||
    !isDeepStrictEqual(assessment.scope, scope) ||
    !isDeepStrictEqual(review.approvalScope, approvalScope)
  )
    return refuse("the assessment asks for another approval");
  if (
    effect?.state !== "planned" ||
    effect.bindingDigest !== bindingDigest ||
    effect.proposal.operationKey !== assessment.operationKey ||
    !isDeepStrictEqual(effect.proposal.scope, scope)
  )
    return refuse("the operation is not the one that was assessed");
  // After a revoked runtime the stage asks again while its first request still waits. Only the new one has a listener.
  const overtaken = previous?.state.tag === "pending" && previous.waiter.itemId === itemId;
  const closed = overtaken && (await closeOvertaken(ctx, previous.state.scope.approvalId));
  // Only a voided approval is replaced. One that was used up stands on its own.
  const replaced = closed || previous?.state.tag === "voided" ? previous.state.scope.approvalId : undefined;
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
          ...(replaced === undefined ? {} : { previousApprovalId: replaced }),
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
    if (error instanceof StorageError && error.final) return refuse(error.code);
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

/** False when it was answered in the meantime. Then the new request stands on its own. */
async function closeOvertaken(ctx: ProjectContext, approvalId: string) {
  try {
    await voidApproval(ctx, approvalId, "digest_changed");
    return true;
  } catch (error) {
    if (!(error instanceof StorageError && error.code === "invalid_transition")) throw error;
    return false;
  }
}

/**
 * Closes what an ended item left open, so that a late answer is refused and nothing approved can still be used.
 * Repeating it is safe. Call it after the end is stored: from then on no approval opens for the item.
 */
export async function closeItemApprovals(ctx: ProjectContext, itemId: string) {
  for (const approvalId of await listOpenApprovals(ctx, itemId)) {
    try {
      await voidApproval(ctx, approvalId, "item_cancelled");
    } catch (error) {
      // It was denied, voided or used up in the meantime.
      if (!(error instanceof StorageError && error.code === "invalid_transition")) throw error;
    }
  }
}
