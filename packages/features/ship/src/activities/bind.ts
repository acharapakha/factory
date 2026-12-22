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
import { joinLabels, matchProtected, outsideScope } from "@acharapakha/factory-domain/policy";
import type { CodeHost } from "@acharapakha/factory-ports/code-host";
import { fingerprint } from "./identity.ts";
import { matchPlan } from "./plan.ts";
import type { ShipSnapshot } from "./types.ts";

export type GateHost = Pick<CodeHost, "liveFacts">;

export interface Bound {
  facts: GateFacts;
  baseRevision: string;
  steps: StepScopeFacts[];
  bundle: ApprovalEvidenceBundle;
  actor: ShipSnapshot["actor"];
  settingsId: string;
  policyVersion: string;
  bindingDigest: Digest;
  diagnosis: boolean;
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
    repo,
    branch,
    baseBranch,
    headSha: headRevision,
    effectClass: diagnosis ? "merge" : "git_push",
    ...(source.openPr === null ? {} : { prNumber: source.openPr }),
    ...(!data.mirrorPath ? {} : { pushedCommitTree: { commitSha: headRevision, mirrorPath: data.mirrorPath } }),
  });
  if (!live.ok) return "liveFacts";
  const { headIncludesBase: ancestry, ref_state: ref, checks_on_head: checks } = live.value;
  if (
    ancestry.status !== "known" ||
    typeof ancestry.includesBase !== "boolean" ||
    ancestry.headSha !== headRevision ||
    ancestry.baseBranch !== baseBranch ||
    (ancestry.includesBase && ancestry.baseSha !== baseRevision)
  )
    return "headIncludesBase";
  if (ref.status !== "known") return "branchHead";
  if (checks.status === "known" && checks.checks.headSha !== headRevision) return "checks";
  const overall = checks.status === "known" ? checks.checks.overall : "none";
  const states = {
    green: "green",
    failed: "red",
    pending: "running",
    none: diagnosis ? "missing" : "deferred",
  } as const;
  const status = states[overall];
  return {
    branch: {
      status: "observed",
      branchHead: ref.state === "present" ? ref.sha : null,
      expectation: diagnosis ? { kind: "at_head" } : { kind: "before_push", expectedOldRevision },
      headIncludesBase: ancestry.includesBase,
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
  const { source, operation, summary, changeSet, policy, settings, declaredScope, actor, evidence } = data;
  if (!source) return "shipSource";
  const { proposal, state, bindingDigest, mergeDenied } = operation;
  const { operationKey, scope } = input;
  if (
    proposal.operationKey !== operationKey ||
    proposal.effectClass !== "merge" ||
    fingerprint(proposal.scope) !== fingerprint(scope) ||
    !validateDigest(bindingDigest)
  )
    return "operation";
  const diagnosis = mergeDenied && (state === "needs_owner" || state === "refused" || state === "in_progress");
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
    const row = data.steps.find((s) => s.stepId === step.stepId);
    if (
      !row ||
      row.operationKey !== operationKey ||
      row.action !== step.destination.effectClass ||
      !validateContract("urn:factory:effects:StepScopeFacts:1", row).ok
    )
      return `stepScopeFacts.${step.stepId}`;
    if (row.artifactRevision !== headRevision) return `artifactRevision.${step.stepId}`;
    if (step.destination.connectorInstanceId && row.targetRef.system !== step.destination.connectorInstanceId)
      return `targetRef.${step.stepId}`;
    if (row.action === "git_push" && (row.targetRef.revision ?? null) !== source.expectedOldRevision)
      return "expectedOldRevision";
    if (step.stepId === plan.mergeStepId && row.targetRef.revision !== baseRevision) return "baseRevision";
    steps.push(row);
  }

  const labels = joinLabels(changeSet.labels, summary.labels);
  if (!Array.isArray(evidence) || evidence.some((e) => !validateContract("urn:factory:common:Ref:1", e.ref).ok))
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

  const observed = await observe(host, data, diagnosis);
  if (typeof observed === "string") return observed;
  const paths = summary.files.map((file) => file.path);
  const hits = matchProtected(paths, policy.protectedPaths);
  const facts: GateFacts = {
    gateKind: input.gateKind,
    headRevision,
    policy: settings.policy,
    mergePolicy: settings.mergePolicy,
    labels,
    changedPaths: paths,
    protectedPaths: [...new Set(hits.map((hit) => hit.path))],
    unreadablePaths: hits.filter((hit) => "unnormalized" in hit).map((hit) => hit.path),
    oneWayPaths: [...new Set(matchProtected(paths, policy.oneWayPaths).map((hit) => hit.path))],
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
    steers: data.steers,
    amendments: data.amendments,
    justifications: data.justifications,
    evidenceRefs: [...new Set(evidence.map((e) => e.ref.id))],
  };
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
  };
}
