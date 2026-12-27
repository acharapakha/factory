import {
  type ApprovalEvidenceBundle,
  type Digest,
  type GateAssessmentInput,
  type Labels,
  type StepScopeFacts,
  validateContract,
  validateDigest,
  validateId,
} from "@acharapakha/factory-contracts";
import type { GateFacts } from "@acharapakha/factory-domain/decisions";
import { joinLabels, matchProtected, outsideScope, STORED_DATA } from "@acharapakha/factory-domain/policy";
import { baseMoved, type CodeHost, host_unreadable, unreadForNow } from "@acharapakha/factory-ports/code-host";
import { fingerprint, isJson } from "./identity.ts";
import { type MarkInputs, markInputs } from "./mark.ts";
import { matchPlan, stepProblem } from "./plan.ts";
import type { AssessmentFacts, ShipSnapshot } from "./types.ts";

export type GateHost = Pick<CodeHost, "liveFacts">;

export interface Bound {
  facts: AssessmentFacts;
  baseRevision: string;
  steps: StepScopeFacts[];
  bundle: ApprovalEvidenceBundle;
  actor: ShipSnapshot["actor"];
  settingsId: string;
  policyVersion: string;
  bindingDigest: Digest;
  diagnosis: boolean;
  critical: MarkInputs;
}

export function unknownLabels(source: string): Labels {
  return { untrusted: true, sensitive: true, uSources: [source], sSources: [source] };
}

async function observe(
  host: GateHost,
  data: ShipSnapshot,
  diagnosis: boolean,
): Promise<Pick<GateFacts, "branch" | "ci"> | string> {
  const { source } = data;
  const { headRevision, baseRevision } = source;
  const { repo, branch, baseBranch, expectedOldRevision } = source;
  const live = await host.liveFacts({
    skipWorkflows: true,
    repo,
    branch,
    baseBranch,
    headSha: headRevision,
    effectClass: diagnosis ? "merge" : "git_push",
    ...(source.requiredChecks === undefined ? {} : { requiredChecks: source.requiredChecks }),
    ...(source.openPr === null ? {} : { prNumber: source.openPr }),
    ...(!data.mirrorPath ? {} : { pushedCommitTree: { commitSha: headRevision, mirrorPath: data.mirrorPath } }),
  });
  // A verdict on such a read would end the work, though nothing is wrong with it.
  // Before the push there is nothing to learn from the checks.
  // After it, a host that doesn't have the commit is only late.
  // When the base or the pushed branch moved, the commit doesn't fit any more, whatever else can't be read.
  const at = live.ok && live.value.ref_state;
  const gone = diagnosis && at && at.status === "known" && !(at.state === "present" && at.sha === headRevision);
  const moved = gone || (live.ok && baseMoved(live.value, baseRevision));
  const late = diagnosis && !moved && live.ok && live.value.checks_on_head;
  if (
    (late && late.status === "unknown" && late.reason === "unverified_404") ||
    unreadForNow(live, [
      ...(moved ? [] : (["headIncludesBase"] as const)),
      "ref_state",
      ...(diagnosis && !moved ? (["checks_on_head"] as const) : []),
    ])
  )
    throw new host_unreadable("The code host can't be read now");
  if (!live.ok) return "liveFacts";
  const { headIncludesBase: ancestry, ref_state: ref, checks_on_head: checks } = live.value;
  if (
    !moved &&
    (ancestry.status !== "known" ||
      typeof ancestry.includesBase !== "boolean" ||
      ancestry.headSha !== headRevision ||
      ancestry.baseBranch !== baseBranch ||
      (ancestry.includesBase && ancestry.baseSha !== baseRevision))
  )
    return "headIncludesBase";
  if (ref.status !== "known") return "branchHead";
  if (checks.status === "known" && checks.checks.headSha !== headRevision) return "checks";
  const states = { green: "green", failed: "red", pending: "running" } as const;
  const overall = checks.status === "known" ? checks.checks.overall : "none";
  if (diagnosis && !moved && overall === "none") return "checks";
  const awaitingPush =
    expectedOldRevision !== headRevision && (checks.status !== "unknown" || checks.reason === "unverified_404");
  const status = overall !== "none" ? states[overall] : awaitingPush ? "deferred" : "missing";
  return {
    branch: {
      status: "observed",
      branchHead: ref.state === "present" ? ref.sha : null,
      expectation: diagnosis ? { kind: "at_head" } : { kind: "before_push", expectedOldRevision },
      headIncludesBase: !moved && ancestry.status === "known" && ancestry.includesBase,
    },
    ci: { status },
  };
}

/** A named source is returned instead of a partial set of facts. */
export async function bind(
  input: GateAssessmentInput,
  data: ShipSnapshot | null,
  host: GateHost,
): Promise<Bound | string> {
  if (!data?.operation) return "operation";
  for (const [name, value] of Object.entries(data)) {
    if (!isJson(value)) return name;
  }
  const { source, operation, summary, changeSet, policy, settings, declaredScope, actor, evidence } = data;
  if (!source) return "shipSource";
  if (declaredScope === undefined) return "declaredScope";
  if (
    declaredScope &&
    (!Array.isArray(declaredScope.globs) ||
      !Array.isArray(declaredScope.contractTests) ||
      !Array.isArray(declaredScope.evidenceRefs))
  )
    return "declaredScope";
  const { proposal, state, bindingDigest, mergeDenied } = operation;
  const { operationKey, scope } = input;
  if (
    !proposal?.scope ||
    typeof mergeDenied !== "boolean" ||
    proposal.operationKey !== operationKey ||
    proposal.effectClass !== "merge" ||
    fingerprint(proposal.scope) !== fingerprint(scope) ||
    !validateDigest(bindingDigest)
  )
    return "operation";
  const diagnosis =
    mergeDenied &&
    (state === "needs_owner" || state === "refused" || state === "in_progress" || state === "superseded_by_route");
  if (!diagnosis && (state !== "planned" || mergeDenied)) return "operationState";
  if (
    !summary ||
    !validateContract("urn:factory:ship:ChangeSummary:1", summary).ok ||
    summary.truncated ||
    summary.repository !== source.repository ||
    summary.baseRevision !== source.baseRevision ||
    summary.headRevision !== source.headRevision
  )
    return "changeSummary";
  if (!data.critical) return "changedFiles";
  const { headRevision, baseRevision } = summary;
  if (!changeSet || changeSet.headRevision !== headRevision) return "changeSet";
  if (!changeSet.labels || !validateContract("urn:factory:common:Labels:1", changeSet.labels).ok) return "labels";
  if (
    !policy ||
    !validateId(policy.version) ||
    !Array.isArray(policy.protectedPaths) ||
    !Array.isArray(policy.oneWayPaths)
  )
    return "policyVersion";
  if (!settings || !validateId(settings.snapshotId)) return "settings";
  if (actor?.kind !== "service" || !validateContract("urn:factory:common:ActorRef:1", actor).ok) return "actor";

  const plan = matchPlan(scope, proposal, source);
  if (!plan) return "proposal";
  if (!Array.isArray(data.steps) || data.steps.length !== proposal.steps.length) return "stepScopeFacts";
  const steps: StepScopeFacts[] = [];
  for (const step of proposal.steps) {
    const row = data.steps.find((s) => s?.stepId === step.stepId);
    if (!row || row.operationKey !== operationKey || !validateContract("urn:factory:effects:StepScopeFacts:1", row).ok)
      return `stepScopeFacts.${step.stepId}`;
    const problem = stepProblem(source, step, row);
    if (problem) return problem;
    steps.push(row);
  }

  const labels = joinLabels(changeSet.labels, summary.labels);
  if (!Array.isArray(evidence) || evidence.some((e) => !validateContract("urn:factory:common:Ref:1", e?.ref).ok))
    return "evidence";
  const bundle = {
    operationKey,
    items: evidence,
    labels: evidence.reduce((all, item) => joinLabels(all, item.ref.labels), labels),
  };
  if (
    !validateContract("urn:factory:security:ApprovalEvidenceBundle:1", bundle, { projectId: scope.projectId }).ok ||
    !evidence.some((e) => e.variant === "diff" && e.ref.id === summary.diffRef && e.digest === summary.diffDigest)
  )
    return "evidence";

  // Bind the citations and choices, never their words. Delivery does not settle a remark.
  if (!Array.isArray(data.ownerInput)) return "ownerInput";
  const ownerInput: ShipSnapshot["ownerInput"] = [];
  for (const entry of data.ownerInput) {
    if (!validateId(entry?.id) || !validateDigest(entry.digest)) return "ownerInput";
    const { kind, id, digest } = entry;
    if (kind === "remark") ownerInput.push({ kind, id, digest });
    else if (kind === "answer" && validateId(entry.askId) && validateId(entry.optionId))
      ownerInput.push({ kind, id, digest, askId: entry.askId, optionId: entry.optionId });
    else return "ownerInput";
  }
  const observed = await observe(host, data, diagnosis);
  if (typeof observed === "string") return observed;
  const paths = summary.files.map((file) => file.path);
  const hits = matchProtected(paths, policy.protectedPaths);
  const oneWay = matchProtected(paths, [...STORED_DATA, ...policy.oneWayPaths]);
  // The approval names the files of the summary, so the rules must have seen each of them.
  const critical = markInputs(data.critical, paths, policy.oneWayPaths);
  if (!critical) return "changedFiles";
  const facts: AssessmentFacts = {
    gateKind: input.gateKind,
    headRevision,
    policy: settings.policy,
    mergePolicy: settings.mergePolicy,
    labels,
    changedPaths: paths,
    protectedPaths: [...new Set(hits.map((hit) => hit.path))],
    unreadablePaths: hits.filter((hit) => "unnormalized" in hit).map((hit) => hit.path),
    oneWayPaths: [...new Set(oneWay.map((hit) => hit.path))],
    ...observed,
    validation: data.validation,
    scope: declaredScope
      ? {
          status: "present",
          outOfScopePaths: outsideScope(paths, declaredScope.globs),
          contractTests: paths.filter((path) => declaredScope.contractTests.includes(path)),
          evidenceRefs: declaredScope.evidenceRefs,
        }
      : { status: "missing" },
    ownerInput,
    steers: {
      status: "present",
      steers: ownerInput.flatMap(({ kind, id }) =>
        kind === "remark" ? [{ steerId: id, citationRef: id, state: "open" as const }] : [],
      ),
    },
    amendments: data.amendments,
    justifications: data.justifications,
    evidenceRefs: [...new Set(evidence.map((e) => e.ref.id))],
  };
  for (const [name, value] of Object.entries(facts)) {
    if (value === undefined) return name;
  }
  return {
    facts,
    baseRevision,
    steps,
    bundle,
    actor,
    settingsId: settings.snapshotId,
    policyVersion: policy.version,
    bindingDigest,
    diagnosis,
    critical,
  };
}
