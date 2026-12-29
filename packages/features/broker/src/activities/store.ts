import { isDeepStrictEqual } from "node:util";
import {
  type Digest,
  type EffectProposal,
  type Scope,
  type StepDispatchRequest,
  validateDigest,
  validateFinalCheck,
  validateStepScopeFacts,
} from "@acharapakha/factory-contracts";
import { finalCheckEvent } from "@acharapakha/factory-domain/effects";
import type { Decision } from "@acharapakha/factory-domain/policy";
import { effectTransaction, type ProjectContext, type Reads, StorageError } from "@acharapakha/factory-platform-db";
import { isOperation, redUntil } from "../stored-operation.ts";
import { fingerprint, isBoundOperation, mergeDigest } from "./facts.ts";
import { answered, Refusal } from "./records.ts";
import type { PullRequestText } from "./request-text.ts";
import { publicationFindings } from "./ticket-named.ts";
import type { BrokerAccess, BrokerOperation, BrokerStore, ShipSource } from "./types.ts";

/** What the app knows beyond storage. Both run inside the operation's transaction and read storage only through `read`. */
export interface BrokerResolver {
  resolve(proposal: EffectProposal, read: Reads, recorded?: PullRequestText): Promise<ShipSource>;
  access(request: StepDispatchRequest, decision: Decision, read: Reads): Promise<BrokerAccess>;
}

function decode(body: unknown): BrokerOperation {
  if (!isOperation(body)) throw new Refusal("invalid_stored_operation");
  return body;
}

/** Binds the broker's store to the project's database. A final storage error becomes a refusal that ends the retries. */
export function brokerStore(context: ProjectContext, resolver: BrokerResolver): BrokerStore {
  return store(context, resolver);
}

/** For ended items only. These transactions cannot authorize another dispatch. */
export function recoveryStore(context: ProjectContext): BrokerStore {
  return store(context, "recovery");
}

function store(context: ProjectContext, resolver: BrokerResolver | "recovery"): BrokerStore {
  return {
    async transaction(operationId, work) {
      try {
        return await effectTransaction(context, operationId, decode, async (draft) => {
          const { read } = draft;
          if (resolver === "recovery") {
            const itemId = draft.operation?.proposal.scope.itemId;
            const item = itemId && (await read.item(itemId));
            if (!item || !["failed", "cancelled", "closed"].includes(item.status)) throw new Refusal("item_not_ended");
          }
          function live() {
            if (resolver === "recovery") throw new Refusal("recovery_only");
            return resolver;
          }
          const lock = draft.lockApproval;
          // Work changes the draft and the locked approval in place, so both keep their identity.
          return work(
            Object.assign(draft, {
              resolve: (proposal: EffectProposal, recorded?: PullRequestText) =>
                live().resolve(proposal, read, recorded),
              access: (request: StepDispatchRequest, decision: Decision) => live().access(request, decision, read),
              waitsUntil: async ({ itemId }: Scope) =>
                itemId === undefined ? null : ((await read.item(itemId))?.ciWaitUntil ?? null),
              // Nothing receives a notification yet, so none is stored. The approval keeps its cause and time.
              lockApproval: async (approvalId: string, stepScopeDigest?: Digest) => {
                const grant = await lock(approvalId, stepScopeDigest);
                return grant && Object.assign(grant, { notifications: [] });
              },
            }),
          );
        });
      } catch (error) {
        if (error instanceof StorageError && error.final) throw new Refusal(error.code);
        throw error;
      }
    },
  };
}

// Everything the broker binds except the commits and diff that the join replaces.
// The published text of a merge alone is the host's verified representation.
function unchanged(body: BrokerOperation) {
  const { source, steps, proposal } = body;
  const { headRevision, baseRevision, previousBaseSha, provenanceDigest, published, expectedOldRevision, ...fixed } =
    source;
  const merge = steps.find((s) => s.action === "merge");
  const text = merge ? mergeDigest(proposal, source, merge.rendered) : steps[1]?.rendered?.digest;
  if (!text) return;
  return fingerprint([fixed, text, steps.at(-1)?.facts.audience]);
}

/** What the ship gate needs from a stored operation, read from the broker's private body. */
export function readShipment(body: unknown) {
  const operation = decode(body);
  const { attempts, observations, plan, source, proposal, approvalId, viaQueue, verifiedPrNumber } = operation;
  const mergeStep = proposal.steps.find((s) => s.actionContract === "merge");
  const proved = (stepId: string) => plan.steps.find((s) => s.stepKey === stepId)?.receipt.tag === "verified";
  const last = attempts.findLast((a) => a.request.stepId === mergeStep?.stepId);
  const before = proposal.steps.filter((s) => s !== mergeStep);
  const proof = observations.findLast((o) => o.stepId === mergeStep?.stepId);
  const seen = proof?.observation;
  const merge =
    seen?.variant === "present_matching" && seen.evidence.probe === "pr_merged_at_sha" ? seen.evidence : null;
  return {
    ...publicationFindings(source),
    unchanged: unchanged(operation),
    prNumber: verifiedPrNumber,
    /**
     * A merge call of the factory's own may have left at some time. It stays so, because a call whose absence was proved
     * can still land.
     */
    mergeTried: attempts.some((a) => a.request.stepId === mergeStep?.stepId && a.check?.result === "allowed"),
    /** The merge was refused after everything before it had been proved. */
    mergeDenied: last?.answer?.receiptState === "denied" && before.every((s) => proved(s.stepId)),
    completion:
      mergeStep && approvalId && proof && proved(mergeStep.stepId) && merge
        ? {
            evidenceRef: proof.ref,
            stepId: mergeStep.stepId,
            approvalId,
            headRevision: source.headRevision,
            baseBranch: source.baseBranch,
            mergedRevision: merge.mergeCommitSha,
            firstParent: merge.firstParentSha,
            ...(viaQueue && { queued: true as const }),
          }
        : null,
  };
}

interface FailedMergeRequest {
  projectId: string;
  itemId: string;
  traversalId: string;
  operationId: string;
  approvalId: string;
  dispatchAttemptId: string;
}

/** Only the attempt that ended the operation can establish a failed merge. A later gate read cannot. */
export function readFailedMerge(body: unknown, request: FailedMergeRequest) {
  if (!isBoundOperation(body)) return null;
  const { plan, proposal, source, verifiedPrNumber: prNumber } = body;
  const { projectId, itemId, traversalId, operationId, approvalId, dispatchAttemptId } = request;
  if (
    body.operationId !== operationId ||
    body.approvalId !== approvalId ||
    !isDeepStrictEqual(proposal.scope, { projectId, itemId, traversalId }) ||
    plan.tag !== "superseded_by_route" ||
    plan.partial?.unresolved?.length !== 0 ||
    !prNumber
  )
    return null;

  const merge = proposal.steps.at(-1);
  if (merge?.actionContract !== "merge") return null;
  const receipt = plan.steps.at(-1)?.receipt;
  if (
    !plan.steps.slice(0, -1).every((s) => s.receipt.tag === "verified") ||
    receipt?.tag !== "denied" ||
    receipt.cause !== "condition_unmet" ||
    receipt.applied !== "not_applied" ||
    answered(body, merge.stepId)
  )
    return null;

  const attempt = body.attempts.find((a) => a.request.dispatchAttemptId === dispatchAttemptId);
  if (
    attempt?.request.stepId !== merge.stepId ||
    attempt.request.operationId !== operationId ||
    attempt.request.operationKey !== proposal.operationKey ||
    attempt.request.approval?.approvalId !== approvalId ||
    !isDeepStrictEqual(attempt.request.scope, proposal.scope) ||
    attempt.answer?.receiptState !== "denied" ||
    attempt.answer.authStateRef !== dispatchAttemptId ||
    attempt.reason !== "final_check_condition_unmet"
  )
    return null;

  const { snapshot, check } = attempt.refusal ?? attempt;
  if (
    !validateFinalCheck(check) ||
    finalCheckEvent(check) !== "final_check_condition_unmet" ||
    check.approvalId !== approvalId ||
    check.operationId !== operationId ||
    check.operationKey !== proposal.operationKey ||
    check.stepId !== merge.stepId ||
    check.evidenceRef !== dispatchAttemptId ||
    (attempt.refusal && (attempt.check?.result !== "allowed" || attempt.authorization?.tag !== "allowed"))
  )
    return null;
  const fact = snapshot?.live?.checks_on_head;
  const pull = snapshot?.live?.pr_state;
  const visibility = snapshot?.live?.repo_visibility;
  const until = redUntil(body, fact);
  // The queue's result is final. It belongs to the commit that the queue made of the approved one.
  const tested = attempt.refusal?.tested;
  const failed = tested
    ? body.queued && tested.overall === "failed" && tested.headSha !== source.headRevision
    : snapshot?.facts.checks?.status === "red" &&
      fact?.status === "known" &&
      fact.checks?.overall === "failed" &&
      until !== undefined &&
      Date.parse(snapshot.facts.observedAt) >= until;
  const { repo, branch, headRevision, baseBranch, baseRevision } = source;
  const representationDigest =
    proposal.steps.length === 1 ? source.expectedPreviousRepresentationDigest : body.steps[1]?.rendered?.digest;
  if (
    !snapshot ||
    !validateStepScopeFacts(snapshot.facts) ||
    snapshot.facts.stepId !== merge.stepId ||
    snapshot.facts.observedAt !== check.destination.checkedAt ||
    snapshot.facts.checks?.evidenceRef !== check.destination.factsRevision ||
    !failed ||
    fact?.status !== "known" ||
    fact.checks?.headSha !== headRevision ||
    snapshot.facts.checks?.evidenceRef !== fingerprint([proposal.operationKey, merge.stepId, snapshot.live]) ||
    pull?.status !== "known" ||
    pull.pr?.prNumber !== prNumber ||
    pull.pr.state !== "open" ||
    pull.pr.merged !== false ||
    pull.pr.draft !== false ||
    pull.pr.headRef !== branch ||
    pull.pr.headSha !== headRevision ||
    pull.pr.baseRef !== baseBranch ||
    (!body.viaQueue && pull.pr.baseSha !== baseRevision) ||
    !validateDigest(representationDigest) ||
    pull.pr.representationDigest !== representationDigest
  )
    return null;
  return {
    repo,
    branch,
    headRevision,
    baseBranch,
    baseRevision,
    prNumber,
    representationDigest,
    checks: tested ?? fact.checks,
    observedAt: snapshot.facts.observedAt,
    publicVisibility: visibility?.status === "known" && visibility.visibility === "public",
  };
}
