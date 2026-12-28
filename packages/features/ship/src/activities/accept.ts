import {
  type AcceptedRevision,
  ActivityContractError,
  type RecordAcceptedInput,
  validateContract,
} from "@acharapakha/factory-contracts";
import { digest, verifyApprovalScopeDigest } from "@acharapakha/factory-contracts/digest";
import { snapshotLabels } from "@acharapakha/factory-domain/policy";
import { GIT_BRANCH_NAME, GIT_OBJECT_ID } from "@acharapakha/factory-ports/code-host";
import { unknownLabels } from "./bind.ts";
import { fingerprint, IDEMPOTENCY_CONFLICT, recordId } from "./identity.ts";
import { matchMerge, stepProblem } from "./plan.ts";
import type { ShipSource, ShipStore } from "./types.ts";

function invalid(field: string): never {
  throw new ActivityContractError("invalid_request", "gate.recordAccepted.v1", [field]);
}

/** The branch that receives the merge, at one revision. It names an accepted revision. */
export function branchTarget({ repo, baseBranch, destinations }: ShipSource, revision: string) {
  const system = destinations.merge.connectorInstanceId;
  return system ? { system, object: `${repo.owner}/${repo.name}:refs/heads/${baseBranch}`, revision } : null;
}

export function parseBranchTarget(object: string) {
  const [, owner, name, branch] = /^([A-Za-z0-9][A-Za-z0-9-]*)\/([\w.-]+):refs\/heads\/(.+)$/.exec(object) ?? [];
  if (!owner || !name || name === "." || name === ".." || !branch || !GIT_BRANCH_NAME.test(branch)) return null;
  return { repo: { owner, name }, branch };
}

export async function accept(store: ShipStore, input: RecordAcceptedInput): Promise<AcceptedRevision> {
  const data = await store.readMerge(input);
  if (data?.state !== "complete") invalid("operation");
  const { proposal, source, approval, assessment, completion, approver, parent } = data;
  const { scope, operationKey, approvalId, mergeStepId } = input;
  const plan = matchMerge(scope, proposal, source);
  if (operationKey !== proposal.operationKey || mergeStepId !== plan?.mergeStepId) invalid("ship plan");

  const approved = approval.scope;
  // A cancel voids the approval but can't take back a merge that was sent under it. The complete operation proves that
  // merge, and `completion` below that it was this approval's. A merge that was never sent completes no operation.
  const cancelledAfterSend = approval.tag === "voided" && approval.cause === "item_cancelled";
  if (
    (approval.tag !== "approved" && approval.tag !== "consumed" && !cancelledAfterSend) ||
    approved.approvalId !== approvalId ||
    approved.kind !== "gate" ||
    !validateContract("urn:factory:security:ApprovalScope:1", approved).ok ||
    !verifyApprovalScopeDigest(approved)
  )
    invalid("approval");
  const { approvalId: linkedId, scopeDigest, ...review } = assessment;
  if (
    assessment.verdict !== "owner_required" ||
    assessment.gateKind !== "ship" ||
    linkedId !== approvalId ||
    assessment.operationKey !== operationKey ||
    fingerprint(assessment.scope) !== fingerprint(scope) ||
    scopeDigest !== approved.scopeDigest ||
    assessment.policyVersion !== approved.policyRevision ||
    assessment.headRevision !== source.headRevision ||
    assessment.baseRevision !== source.baseRevision
  )
    invalid("assessment");
  const { bundle } = data;
  if (
    bundle.operationKey !== operationKey ||
    fingerprint(bundle) !== approved.evidenceDigest ||
    !bundle.items.some(
      (item) => item.ref.id === recordId([assessment.assessmentId, "review"]) && item.digest === fingerprint(review),
    ) ||
    fingerprint([...new Set(bundle.items.map((item) => item.ref.id))]) !== fingerprint(approved.evidenceRefs)
  )
    invalid("approval evidence");
  if (approved.steps.length !== proposal.steps.length) invalid("approval steps");
  for (const [index, step] of proposal.steps.entries()) {
    const row = approved.steps[index];
    if (!row || row.operationKey !== operationKey || stepProblem(source, step, row)) invalid(`${step.stepId} scope`);
  }
  if (
    completion.stepId !== mergeStepId ||
    completion.approvalId !== approvalId ||
    completion.headRevision !== source.headRevision ||
    completion.baseBranch !== source.baseBranch ||
    !GIT_OBJECT_ID.test(completion.mergedRevision) ||
    !GIT_OBJECT_ID.test(completion.firstParent) ||
    (completion.queued !== true && completion.firstParent !== source.baseRevision) ||
    completion.firstParent === completion.mergedRevision
  )
    invalid("merge evidence");

  // A PR is transient. Parent lookups use the repository and the branch that received the merge.
  const target = branchTarget(source, completion.mergedRevision);
  if (!target) invalid("merge scope");
  if (
    parent &&
    (parent.target.system !== target.system ||
      parent.target.object !== target.object ||
      parent.target.revision !== completion.firstParent ||
      parent.revisionDigest !== digest({ ...parent.target }) ||
      !validateContract("urn:factory:security:AcceptedRevision:1", parent).ok)
  )
    invalid("parent");
  const revision: AcceptedRevision = {
    revisionRef: recordId(target),
    target,
    revisionDigest: digest(target),
    integrityDecisionRef: approvalId,
    approver,
    policyRevision: approved.policyRevision,
    evidenceRefs: [...new Set([...approved.evidenceRefs, completion.evidenceRef, assessment.assessmentId])],
    changeSetLabels: assessment.labels,
    parents: parent ? [parent.revisionRef] : [],
    snapshotLabels: snapshotLabels(
      [parent?.snapshotLabels ?? unknownLabels(completion.evidenceRef)],
      assessment.labels,
    ),
  };
  if (!validateContract("urn:factory:security:AcceptedRevision:1", revision).ok) invalid("accepted revision");
  const stored = await store.recordAccepted(input, revision);
  if (fingerprint(stored) !== fingerprint(revision))
    throw new IDEMPOTENCY_CONFLICT("IDEMPOTENCY_CONFLICT: target already accepted with different evidence");
  return stored;
}
