import {
  type AcceptedRevision,
  ActivityContractError,
  type RecordAcceptedInput,
  validateContract,
} from "@acharapakha/factory-contracts";
import { digest, verifyApprovalScopeDigest } from "@acharapakha/factory-contracts/digest";
import { snapshotLabels } from "@acharapakha/factory-domain/policy";
import { GIT_BRANCH_NAME, GIT_OBJECT_ID, host_unreadable } from "@acharapakha/factory-ports/code-host";
import { type GateHost, unknownLabels } from "./bind.ts";
import { fingerprint, IDEMPOTENCY_CONFLICT, recordId } from "./identity.ts";
import { matchMerge, stepProblem } from "./plan.ts";
import type { MergeSnapshot, ShipSource, ShipStore } from "./types.ts";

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

const OWN = "the factory tried to merge it itself";

/** A merge without the broker's proof. Only the code host's statement shows it. */
async function mergedOutside(store: ShipStore, host: GateHost, input: RecordAcceptedInput, found: MergeSnapshot) {
  const { source, prNumber } = found;
  if (prNumber === undefined || !host.prStatus || !host.firstParent) invalid("operation");
  if (found.mergeTried) invalid(OWN);
  const read = await host.prStatus(source.repo, prNumber);
  if (!read.ok) throw new host_unreadable("The pull request can't be read now");
  const pr = read.value;
  if (pr.state !== "merged") invalid("pull request is not merged");
  if (pr.headSha !== source.headRevision) invalid("pull request merged another commit");
  if (pr.baseRef !== source.baseBranch) invalid("pull request merged into another branch");
  const firstParent = await host.firstParent(source.repo, pr.mergeCommitSha);
  if (firstParent === null) throw new host_unreadable("The merge commit can't be read now");
  const data = await store.readMerge(input, firstParent);
  if (!data) invalid("operation");
  const completion: NonNullable<MergeSnapshot["completion"]> = {
    outside: true,
    evidenceRef: data.assessment.assessmentId,
    stepId: input.mergeStepId,
    approvalId: input.approvalId,
    headRevision: pr.headSha,
    baseBranch: pr.baseRef,
    mergedRevision: pr.mergeCommitSha,
    firstParent,
  };
  return { ...data, completion };
}

export async function accept(store: ShipStore, host: GateHost, input: RecordAcceptedInput): Promise<AcceptedRevision> {
  const found = await store.readMerge(input);
  if (!found || (found.completion && found.state !== "complete")) invalid("operation");
  const data = found.completion
    ? { ...found, completion: found.completion }
    : await mergedOutside(store, host, input, found);
  const { proposal, source, approval, assessment, completion, approver, parent } = data;
  const { outside } = completion;
  const { scope, operationKey, approvalId, mergeStepId } = input;
  const plan = matchMerge(scope, proposal, source);
  if (operationKey !== proposal.operationKey || mergeStepId !== plan?.mergeStepId) invalid("ship plan");

  const approved = approval.scope;
  // A cancel voids the approval but can't take back a merge that was sent under it. The complete operation proves that
  // merge, and `completion` below that it was this approval's. A merge that was never sent completes no operation.
  const cancelledAfterSend = !outside && approval.tag === "voided" && approval.cause === "item_cancelled";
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
    (completion.queued !== true && !outside && completion.firstParent !== source.baseRevision) ||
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
  // What happened while the pull request was read counts. The host had already stated the merge before this snapshot, so
  // a merge that the factory reserves after it isn't this one, and a later withdrawal comes after the acceptance.
  const stillHolds = (now: MergeSnapshot | null) => {
    if (now?.approval.tag !== "approved" && now?.approval.tag !== "consumed") invalid("approval");
    if (now.mergeTried) invalid(OWN);
  };
  const stored = await store.recordAccepted(input, revision, outside && stillHolds);
  if (fingerprint(stored) !== fingerprint(revision))
    throw new IDEMPOTENCY_CONFLICT("IDEMPOTENCY_CONFLICT: target already accepted with different evidence");
  return stored;
}
