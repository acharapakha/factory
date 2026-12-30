import { isDeepStrictEqual } from "node:util";
import {
  ActivityContractError,
  type ActorRef,
  type ApprovalAnswer,
  type ApprovalAnswerRequest,
  type ApprovalRef,
  type ApprovalScope,
  implementActivity,
  type PipelineApprovalResolved,
  type PolicyApprovalRequest,
  validateApprovalEvidenceBundle,
  validateCommandId,
  validateCriticalMark,
  validateDigest,
  validateGateAssessment,
} from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import type { Clock } from "@acharapakha/factory-contracts/kernel";
import {
  listOpenApprovals,
  type ProjectContext,
  type Reads,
  readTogether,
  recordApproval,
  StorageError,
  StorageRefusal,
} from "@acharapakha/factory-platform-db";
import { publicationApprovalHolds, reviewMay } from "../api/who-approves.ts";
import { approvalFact, approvalPolicy } from "../approval-record.ts";

const approvalStore = { readTogether, recordApproval };

export interface ApprovalRequestDeps {
  readonly store?: typeof approvalStore;
  /** The project as this service may open it. */
  context(projectId: string): Promise<ProjectContext>;
  readonly actor: ActorRef;
  readonly servingBuild: string;
  readonly clock: Clock;
  /** Set only where a passed review may approve. The paths are those that the project calls critical now. */
  readonly reviewApproval?: { readonly criticalPaths: readonly string[] } | false;
  readonly report?: (line: string) => void;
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
  if (!validateGateAssessment(assessment) || !validateApprovalEvidenceBundle(bundle) || !validateDigest(bindingDigest))
    return null;
  const hits = "mark" in body && validateCriticalMark(body.mark) ? body.mark.hits : [];
  const knowsOfNo = hits.some(({ rule }) => rule === "taken_back" || rule === "earlier_answer_unknown");
  const facts = "facts" in body ? body.facts : null;
  const ownerInput =
    hits.length && facts && typeof facts === "object" && "ownerInput" in facts ? facts.ownerInput : null;
  return { assessment, bundle, bindingDigest, approvalScope, knowsOfNo, ownerInput };
}

/**
 * The approvals that come before this one, newest first, each with the pass that asked for it. The gate's assessments
 * name them, also those whose request never arrived, so an approval that is missing here is a later one.
 */
async function earlierOnes(read: Pick<Reads, "shipRecords">, previous: string | undefined) {
  const passes = new Map<string, string | undefined>();
  for (let id = previous; id !== undefined && !passes.has(id); ) {
    const [assessed] = await read.shipRecords("assessment", id);
    const assessment = reviewOf(assessed)?.assessment;
    passes.set(id, assessment?.scope.traversalId);
    id = assessment?.previousApprovalId;
  }
  return passes;
}

/** A failed attempt must leave the item waiting for an answer, even when reporting fails too. */
export async function answerAutomatically(
  { report }: Pick<ApprovalRequestDeps, "report">,
  approvalId: string,
  by: "review" | "publication rule",
  eligible: () => Promise<boolean>,
  store: () => Promise<void>,
) {
  try {
    if (!(await eligible())) return "ineligible";
    await store();
    return "answered";
  } catch {
    try {
      report?.(`Could not confirm an approval by ${by} for ${approvalId}. Check the pending approvals.`);
    } catch {
      // Reporting must not end the ship stage either.
    }
    return "failed";
  }
}

export async function answerFromReview(
  deps: Pick<ApprovalRequestDeps, "reviewApproval" | "report">,
  approvalId: string,
  eligible: () => Promise<boolean>,
  store: () => Promise<void>,
) {
  if (deps.reviewApproval) return answerAutomatically(deps, approvalId, "review", eligible, store);
}

async function storeAnswer(
  deps: ApprovalRequestDeps,
  ctx: ProjectContext,
  { approvalId, scopeDigest }: ApprovalRef,
  source: { via: "publication-rule" } | { via: "agent-review"; mayApprove: ReturnType<typeof reviewMay> },
) {
  const commandId = digest(["approval", approvalId, source.via]);
  if (!validateCommandId(commandId)) throw new Error("Invalid approval command ID");
  const response = { approvalId, expectedDigest: scopeDigest, commandId, decision: "approve" } as const;
  await (deps.store ?? approvalStore).recordApproval(
    ctx,
    {
      workflowId: `approval/${approvalId}`,
      effectSeq: source.via === "publication-rule" ? 3 : 2,
      operation: source.via === "publication-rule" ? "approval.publication" : "approval.review",
      input: response,
    },
    approvalPolicy,
    async ({ area, labelCursor }) => {
      const { answer, approver, stored } =
        source.via === "publication-rule"
          ? await area.approveByPublicationRule(response, publicationApprovalHolds)
          : await area.approveByReview(response, source.mayApprove);
      if ((!answer && source.via === "agent-review") || !stored.bundle)
        throw new StorageRefusal("invalid_request", "missing evidence");
      const fact = approvalFact({
        approvalId,
        itemId: stored.waiter.itemId,
        scopeDigest,
        state: "approved",
        ...(answer && {
          reviewRunId: answer.reviewRunId,
          reviewRules: answer.rules,
          ...(answer.sameProvider && { sameProvider: true }),
        }),
        actor: approver,
        labels: stored.bundle.labels,
        servingBuild: deps.servingBuild,
        at: new Date(deps.clock.now()).toISOString(),
        causation: { variant: "request", requestId: commandId, correlationId: commandId },
        labelCursor: await labelCursor(),
      });
      return { result: approvalId, entries: [fact] };
    },
  );
}

async function tryPublication(
  deps: ApprovalRequestDeps,
  ctx: ProjectContext,
  ref: ApprovalRef,
  { steps }: ApprovalScope,
) {
  // A merge must reach its review even when the publication rule cannot be read.
  if (
    steps.length !== 2 ||
    steps[0]?.action !== "git_push" ||
    (steps[1]?.action !== "open_pr" && steps[1]?.action !== "update_pr")
  )
    return tryReview(deps, ctx, ref);
  const result = await answerAutomatically(
    deps,
    ref.approvalId,
    "publication rule",
    () =>
      (deps.store ?? approvalStore).readTogether(ctx, async (read) => {
        const stored = await read.approval(ref.approvalId);
        return stored?.state.tag === "pending" && publicationApprovalHolds(read, stored);
      }),
    () => storeAnswer(deps, ctx, ref, { via: "publication-rule" }),
  );
  if (result === "ineligible") await tryReview(deps, ctx, ref);
}

async function tryReview(deps: ApprovalRequestDeps, ctx: ProjectContext, ref: ApprovalRef) {
  if (!deps.reviewApproval) return;
  const mayApprove = reviewMay(deps.reviewApproval.criticalPaths);
  return answerFromReview(
    deps,
    ref.approvalId,
    () =>
      (deps.store ?? approvalStore).readTogether(ctx, async (read) => {
        const stored = await read.approval(ref.approvalId);
        return stored?.state.tag === "pending" && (await mayApprove(read, stored)) !== null;
      }),
    () => storeAnswer(deps, ctx, ref, { via: "agent-review", mayApprove }),
  );
}

async function request(deps: ApprovalRequestDeps, input: PolicyApprovalRequest): Promise<ApprovalRef> {
  if (input.variant !== "open") return refuse("a step cannot be attached to an open approval");
  const { scope, approvalScope, authorizationRef, proposalRef } = input;
  const { projectId, itemId, runId, assignmentId } = scope;
  if (!itemId || runId || assignmentId) return refuse("only a work item can wait for an approval");
  if (approvalScope.kind !== "gate" || approvalScope.riskTier !== "T3") return refuse("not a gate approval");
  const { approvalId, scopeDigest } = approvalScope;
  const ctx = await deps.context(projectId);

  const { stored, review, effect, earlier } = await (deps.store ?? approvalStore).readTogether(ctx, async (read) => {
    const record = reviewOf((await read.shipRecord("assessment", authorizationRef))?.body);
    return {
      stored: await read.approval(approvalId),
      review: record,
      effect: await read.effect(proposalRef),
      earlier: await earlierOnes(read, record?.assessment.previousApprovalId),
    };
  });
  // A repeat is answered from what is stored: the operation may have moved on since.
  if (stored) {
    const same =
      isDeepStrictEqual(stored.state.scope, approvalScope) &&
      isDeepStrictEqual(stored.waiter, { kind: "item", itemId });
    if (!same) return refuse("the approval ID is taken");
    const ref = { approvalId, scopeDigest, state: stored.state.tag };
    if (ref.state === "pending") await tryPublication(deps, ctx, ref, stored.state.scope);
    return ref;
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
  const { actor, servingBuild } = deps;
  const correlationId = authorizationRef;
  try {
    await (deps.store ?? approvalStore).recordApproval(
      ctx,
      {
        workflowId: `approval/${approvalId}`,
        effectSeq: 0,
        operation: NAME,
        input: { scopeDigest, authorizationRef, proposalRef, itemId },
      },
      approvalPolicy,
      async ({ area, labelCursor }) => {
        const before = await area.replace(itemId, [...earlier.keys()]);
        // Older assessments could omit received remarks and answers. Delivery can change after assessment.
        const ownerInput = (await area.ownerInput(itemId)).map(({ runId, sequence, state, ...entry }) => entry);
        if (ownerInput.length && !isDeepStrictEqual(ownerInput, review.ownerInput))
          throw new StorageRefusal("late_answer", "the assessment missed owner input");
        // A no that came after the assessment is in no mark, so this approval would forget it.
        const sentBack =
          before?.tag === "denied" &&
          (await area.returns(itemId)).some(
            (entry) => entry.approvalId === before.scope.approvalId && entry.kind === "sent_back",
          );
        const saidNo =
          (before?.tag === "denied" && !sentBack) || (before?.tag === "voided" && before.cause === "revoked");
        if (saidNo && !review.knowsOfNo) throw new StorageRefusal("late_answer", "the owner said no meanwhile");
        // A denial ends its pass, so only a later one may ask again. The stage may not have heard of it yet.
        const pass = before?.tag === "denied" ? earlier.get(before.scope.approvalId) : undefined;
        if (pass !== undefined && pass === scope.traversalId)
          throw new StorageRefusal("late_answer", "the denial ended this pass");
        // One that was denied or used up stands on its own.
        const replaced = before?.tag === "voided" ? before.scope.approvalId : undefined;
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
  // The item already listens for the signal. Its answer can arrive before this request returns.
  const ref = { approvalId, scopeDigest, state: "pending" } as const;
  await tryPublication(deps, ctx, ref, approvalScope);
  return ref;
}

/** What the waiting item was told of its approval, or will be. An approval of another item is none of its own. */
async function readAnswer(
  deps: ApprovalRequestDeps,
  { projectId, itemId, approvalId }: ApprovalAnswerRequest,
): Promise<ApprovalAnswer> {
  const ctx = await deps.context(projectId);
  const answer = () =>
    (deps.store ?? approvalStore).readTogether(ctx, async (read) => ({
      stored: await read.approval(approvalId),
      returns: await read.sentBack(itemId),
    }));
  let { stored, returns } = await answer();
  if (stored?.state.tag === "pending" && isDeepStrictEqual(stored.waiter, { kind: "item", itemId })) {
    const { scopeDigest } = stored.state.scope;
    if ((await tryReview(deps, ctx, { approvalId, scopeDigest, state: "pending" })) === "answered")
      ({ stored, returns } = await answer());
  }
  if (!stored || !isDeepStrictEqual(stored.waiter, { kind: "item", itemId })) return { variant: "none" };
  const { state } = stored;
  if (state.tag === "pending") return { variant: "none" };
  return {
    variant: "resolved",
    resolved: {
      projectId,
      approvalId,
      scopeDigest: state.scope.scopeDigest,
      // Using an approval up is no other answer.
      state: state.tag === "consumed" ? "approved" : state.tag,
      ...(state.tag === "voided" && { voidCause: state.cause }),
      ...(returns.some((one) => one.approvalId === approvalId) && { sentBack: true }),
    },
  };
}

export function approvalActivities(deps: ApprovalRequestDeps) {
  return [
    implementActivity(NAME, (input) => request(deps, input)),
    implementActivity("approval.readAnswer.v1", (input) => readAnswer(deps, input)),
  ] as const;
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
