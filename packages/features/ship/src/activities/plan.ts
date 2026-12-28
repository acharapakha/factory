import {
  ActivityContractError,
  type ApprovalStepScope,
  type CommandId,
  type EffectProposal,
  type EffectStepPlan,
  type PublicationPlan,
  type Scope,
  type ShipPlan,
  type StageRequest,
  validateCommandId,
  validateContract,
  validateDigest,
  validateId,
} from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import {
  type CodeHostEffectClass,
  type CodeHostProbeName,
  GIT_BRANCH_NAME,
  GIT_OBJECT_ID,
} from "@acharapakha/factory-ports/code-host";
import { fingerprint, isJson, recordId } from "./identity.ts";
import type { ShipSource } from "./types.ts";

function invalid(field: string): never {
  throw new ActivityContractError("invalid_request", "gate.planShip.v1", [field]);
}

// Temporal uses the exception class name as the failure type in the workflow retry policy.
class stale_revision extends Error {
  readonly code = "stale_revision";
  readonly nonRetryable = true;
}

export const PLAN_KINDS = ["ship", "publication", "merge"] as const;
type PlanKind = (typeof PLAN_KINDS)[number];

function command({ projectId, requestId }: StageRequest, kind: PlanKind): CommandId {
  const key = [projectId, requestId, "propose"];
  const commandId = recordId(kind === "ship" ? key : [...key, kind]);
  if (!validateCommandId(commandId)) invalid("commandId");
  return commandId;
}

export function planShip(request: StageRequest, source: ShipSource | null): ShipPlan {
  if (!source?.headRevision) throw new stale_revision("No current headRevision to ship");
  return buildPlan(request, command(request, "ship"), source, "ship");
}

export function planPublication(request: StageRequest, source: ShipSource): PublicationPlan {
  return buildPlan(request, command(request, "publication"), source, "publication");
}

export function planMerge(request: StageRequest, source: ShipSource): ShipPlan {
  return buildPlan(request, command(request, "merge"), source, "merge");
}

/** Callers must explicitly opt into matching a split operation. */
export function matchPlan(scope: Scope, proposal: EffectProposal, source: ShipSource): ShipPlan | null;
export function matchPlan(
  scope: Scope,
  proposal: EffectProposal,
  source: ShipSource,
  kind: PlanKind,
): ShipPlan | PublicationPlan | null;
export function matchPlan(scope: Scope, proposal: EffectProposal, source: ShipSource, kind: PlanKind = "ship") {
  if (!validateContract("urn:factory:effects:EffectProposal:1", proposal).ok) return null;
  try {
    const plan = buildPlan(scope, proposal.commandId, source, kind);
    return fingerprint(proposal) === fingerprint(plan.proposal) ? plan : null;
  } catch (error) {
    if (error instanceof ActivityContractError) return null;
    throw error;
  }
}

// A stored three-step plan remains valid even when a new request would plan only the merge.
export function matchMerge(scope: Scope, proposal: EffectProposal, source: ShipSource) {
  const plan = matchPlan(scope, proposal, source, proposal.steps?.length === 1 ? "merge" : "ship");
  return plan && "mergeStepId" in plan ? plan : null;
}

/** Broker targets use branch coordinates until a PR number is pinned. */
export function stepProblem(
  source: ShipSource,
  step: EffectStepPlan,
  row: Pick<ApprovalStepScope, "stepId" | "action" | "artifactRevision" | "targetRef">,
): string | undefined {
  const { stepId, destination } = step;
  if (row.stepId !== stepId || row.action !== destination.effectClass) return `stepScopeFacts.${stepId}`;
  if (row.artifactRevision !== source.headRevision) return `artifactRevision.${stepId}`;
  const { repo, branch, baseBranch, openPr, expectedOldRevision, baseRevision } = source;
  const pr = openPr === null ? `:${branch}->${baseBranch}` : `#${openPr}`;
  const object = `${repo.owner}/${repo.name}${stepId === "push" ? `:refs/heads/${branch}` : pr}`;
  const { targetRef } = row;
  if (targetRef.system !== destination.connectorInstanceId || targetRef.object !== object) return `targetRef.${stepId}`;
  if (stepId === "push" && (targetRef.revision ?? null) !== expectedOldRevision) return "expectedOldRevision";
  if (stepId === "merge" && targetRef.revision !== baseRevision) return "baseRevision";
  if (stepId === "pr" && targetRef.revision !== source.headRevision) return "targetRef.pr";
  return undefined;
}

/** A traversal has one operation per kind, head and base, even when it asks for another plan. */
export function shipKey(
  { projectId, itemId, traversalId }: Pick<StageRequest, "projectId" | "itemId" | "traversalId">,
  { repository, headRevision, baseRevision }: Pick<ShipSource, "repository" | "headRevision" | "baseRevision">,
  kind: PlanKind = "ship",
) {
  const key = [projectId, itemId, traversalId, repository, headRevision, baseRevision];
  return recordId(kind === "ship" ? key : [...key, kind]);
}

function buildPlan(scope: Scope, commandId: CommandId, source: ShipSource, kind: "ship" | "merge"): ShipPlan;
function buildPlan(scope: Scope, commandId: CommandId, source: ShipSource, kind: PlanKind): ShipPlan | PublicationPlan;
function buildPlan(scope: Scope, commandId: CommandId, source: ShipSource, kind: PlanKind) {
  const { projectId, itemId, traversalId } = scope;
  if (!itemId || !traversalId) invalid("scope");
  const {
    repository,
    repo,
    branch,
    baseBranch,
    baseRevision,
    headRevision,
    expectedOldRevision,
    openPr,
    mergeMethod,
    prDigest,
    destinations,
  } = source;
  for (const field of ["branch", "title", "body"] as const) {
    if (source.textVisibility?.[field] !== "public") invalid(field);
  }
  if (mergeMethod !== "merge" && mergeMethod !== "squash") invalid("mergeMethod");
  if (
    !validateId(repository) ||
    typeof repo?.owner !== "string" ||
    !/^[A-Za-z0-9][A-Za-z0-9-]*$/.test(repo.owner) ||
    typeof repo.name !== "string" ||
    !/^[\w.-]+$/.test(repo.name) ||
    repo.name === "." ||
    repo.name === ".." ||
    (repo.defaultBranch !== undefined &&
      (typeof repo.defaultBranch !== "string" || !GIT_BRANCH_NAME.test(repo.defaultBranch)))
  )
    invalid("repo");
  const system = destinations?.push?.connectorInstanceId;
  if (!validateId(system)) invalid("connectorInstanceId");
  for (const id of ["push", "pr", "merge"] as const) {
    const destination = destinations[id];
    if (destination?.connectorInstanceId !== system) invalid("connectorInstanceId");
    if (!validateId(destination.targetRef)) invalid(`targetRef.${id}`);
  }
  if (!isJson(source)) invalid("source");
  if (!validateDigest(prDigest)) invalid("prDigest");
  if (!GIT_OBJECT_ID.test(headRevision)) invalid("headRevision");
  if (!GIT_OBJECT_ID.test(baseRevision) || typeof baseBranch !== "string" || !GIT_BRANCH_NAME.test(baseBranch))
    invalid("base");
  if (
    typeof branch !== "string" ||
    !GIT_BRANCH_NAME.test(branch) ||
    branch === baseBranch ||
    branch === repo.defaultBranch
  )
    invalid("branch");
  if (expectedOldRevision !== null && !GIT_OBJECT_ID.test(expectedOldRevision)) invalid("expectedOldRevision");
  if (openPr !== null && (!Number.isSafeInteger(openPr) || openPr < 1)) invalid("openPr");
  if (kind === "merge" && (openPr === null || expectedOldRevision !== headRevision)) invalid("published change");

  const operationKey = shipKey({ projectId, itemId, traversalId }, source, kind);
  // Split plans also pin the inputs of the steps they omit. When those destinations were looked at is no input: planning
  // again must give the same operation. Keep the original digests for replay.
  const untimed = (id: keyof typeof destinations) => ({ ...destinations[id], checkedAt: null });
  const inputs: ShipSource = source;
  const subject =
    kind === "ship"
      ? { system, repository, repo, branch, baseBranch, baseRevision, headRevision, openPr }
      : { ...inputs, destinations: { push: untimed("push"), pr: untimed("pr"), merge: untimed("merge") } };
  const step = (
    stepId: keyof typeof destinations,
    action: CodeHostEffectClass,
    dependsOn: string[],
    probe: CodeHostProbeName,
    expectedTargetState: string,
    payload: unknown,
  ): EffectStepPlan => ({
    stepId,
    dependsOn,
    targetRef: destinations[stepId].targetRef,
    expectedTargetState,
    inputDigest: fingerprint({ subject, action, payload }),
    destination: { ...destinations[stepId], effectClass: action },
    probeContract: probe,
    actionContract: action,
    completionContract: probe,
  });
  const steps: EffectStepPlan[] = [];
  if (kind !== "merge") {
    steps.push(
      step("push", "git_push", [], "ref_equals_sha", headRevision, { expectedOldRevision }),
      openPr === null
        ? step("pr", "open_pr", ["push"], "pr_exists_matching", "open", { prDigest })
        : step("pr", "update_pr", ["push"], "pr_matches_digest", "open", { prDigest }),
    );
  }
  if (kind !== "publication") {
    steps.push(step("merge", "merge", kind === "ship" ? ["pr"] : [], "pr_merged_at_sha", "merged", { mergeMethod }));
  }
  const inputDigest = digest(steps.map(({ stepId, targetRef, inputDigest }) => ({ stepId, targetRef, inputDigest })));
  const proposal: EffectProposal = {
    commandId,
    scope: { projectId, itemId, traversalId },
    operationKey,
    effectClass: kind === "publication" ? "open_pr" : "merge",
    inputDigest,
    onPartial: "complete_forward",
    steps,
  };
  if (kind === "publication") {
    const plan = { proposal };
    if (!validateContract("urn:factory:ship:PublicationPlan:1", plan).ok) invalid("publication plan");
    return plan;
  }
  const plan: ShipPlan = { proposal, mergeStepId: "merge" };
  if (!validateContract("urn:factory:ship:ShipPlan:1", plan).ok) invalid("ship plan");
  return plan;
}
