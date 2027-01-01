import {
  type ApprovalEvidenceBundle,
  type ChangeSummary,
  type Digest,
  type GateAssessmentInput,
  type Labels,
  type StepScopeFacts,
  validateContract,
  validateDigest,
  validateId,
  validateReviewAnswer,
} from "@acharapakha/factory-contracts";
import type { GateFacts } from "@acharapakha/factory-domain/decisions";
import { joinLabels, matchProtected, outsideScope, STORED_DATA } from "@acharapakha/factory-domain/policy";
import {
  baseMoved,
  type CodeHost,
  type CodeHostLiveFacts,
  type CodeHostRepo,
  type CodeHostResult,
  type CodeHostUnknownFact,
  host_unreadable,
  unknownForNow,
  unreadForNow,
} from "@acharapakha/factory-ports/code-host";
import { fingerprint, isJson } from "./identity.ts";
import { type MarkInputs, markInputs, ownerFacts } from "./mark.ts";
import { matchMerge, matchPlan, stepProblem } from "./plan.ts";
import type { AssessmentFacts, GateInputs, ShipSnapshot } from "./types.ts";

export type GateHost = Pick<CodeHost, "liveFacts"> & {
  includesCommit?(repo: CodeHostRepo, branch: string, base: string, head: string): Promise<boolean | null>;
  prStatus?(
    repo: CodeHostRepo,
    number: number,
  ): Promise<
    CodeHostResult<
      | { readonly state: "open" | "closed"; readonly headSha?: string; readonly mergeability?: string }
      | {
          readonly state: "merged";
          readonly headSha: string;
          readonly baseRef: string;
          readonly mergeCommitSha: string;
        }
    >
  >;
  mergeRule?(
    repo: CodeHostRepo,
    branch: string,
  ): Promise<
    CodeHostResult<{
      readonly requiresMergeQueue: boolean | CodeHostUnknownFact;
      readonly requiresUpToDate?: boolean | null;
    }>
  >;
  firstParent?(repo: CodeHostRepo, revision: string): Promise<string | null>;
};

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

type Observation = "before_push" | "before_merge" | "diagnosis";

async function queueTestsAdvancedBase(
  host: GateHost,
  source: NonNullable<GateInputs["source"]>,
  live: CodeHostLiveFacts,
) {
  const { base_ref: base } = live;
  const { repo, baseBranch, baseRevision, openPr, headRevision, expectedOldRevision } = source;
  if (base.status !== "known" || base.state !== "present" || !host.mergeRule || !host.includesCommit) return false;
  const rule = await host.mergeRule(repo, baseBranch);
  const queue = rule.ok && rule.value.requiresMergeQueue;
  if ((!rule.ok && unreadForNow(rule, [])) || (typeof queue === "object" && unknownForNow(queue)))
    throw new host_unreadable("The target branch rules can't be read now");
  if (queue !== true) return false;
  const includesBase = await host.includesCommit(repo, baseBranch, baseRevision, base.sha);
  if (includesBase === null) throw new host_unreadable("The target branch ancestry can't be read now");
  if (!includesBase) return false;
  // Only an already published pull request can report whether this exact head clashes.
  if (openPr === null || expectedOldRevision !== headRevision) return false;
  if (!host.prStatus) return false;
  const pr = await host.prStatus(repo, openPr);
  if (
    (!pr.ok && unreadForNow(pr, [])) ||
    (pr.ok && pr.value.state === "open" && pr.value.mergeability === "calculating")
  )
    throw new host_unreadable("The pull request mergeability can't be read now");
  return (
    pr.ok &&
    pr.value.state === "open" &&
    pr.value.headSha === headRevision &&
    (pr.value.mergeability === "behind" || pr.value.mergeability === "mergeable" || pr.value.mergeability === "blocked")
  );
}

async function observe(
  host: GateHost,
  data: GateInputs,
  mode: Observation,
): Promise<Pick<GateFacts, "branch" | "ci"> | string> {
  const diagnosis = mode === "diagnosis";
  const atHead = mode !== "before_push";
  const { source } = data;
  const { headRevision, baseRevision } = source;
  const { repo, branch, baseBranch, expectedOldRevision } = source;
  const live = await host.liveFacts({
    repo,
    branch,
    baseBranch,
    headSha: headRevision,
    effectClass: atHead ? "merge" : "git_push",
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
      "base_ref",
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
  const canDefer = checks.status !== "unknown" || checks.reason === "unverified_404";
  // Right after a publication the checks still run or are absent. The broker waits for them before the merge, and only
  // its refusal of a red one can send the change back.
  const deferred =
    canDefer &&
    (mode === "before_merge" ? overall !== "green" : overall === "none" && expectedOldRevision !== headRevision);
  const status = deferred ? "deferred" : overall === "none" ? "missing" : states[overall];
  const branchHead = ref.state === "present" ? ref.sha : null;
  const expectedHead = atHead ? headRevision : expectedOldRevision;
  const queueTestsHead =
    mode === "before_merge" &&
    moved &&
    branchHead === expectedHead &&
    (await queueTestsAdvancedBase(host, source, live.value));
  return {
    branch: {
      status: "observed",
      branchHead,
      expectation:
        mode === "before_push"
          ? { kind: "before_push", expectedOldRevision }
          : { kind: diagnosis ? "at_head" : "before_merge" },
      headIncludesBase: !moved && ancestry.status === "known" && ancestry.includesBase,
      ...(queueTestsHead && { queueTestsAdvancedBase: true as const }),
    },
    ci: { status },
  };
}

/** Storage proves identical patches. A later join also needs its own proof. */
function reviewOf(
  { traversalId, run, original }: NonNullable<ShipSnapshot["reviewer"]>,
  summary: ChangeSummary,
  bundle: ApprovalEvidenceBundle,
  projectId: GateAssessmentInput["scope"]["projectId"],
): Pick<AssessmentFacts, "reviewedChange" | "review" | "reviewReasons" | "reviewsUnanswered"> {
  const { headRevision, diffDigest } = original ?? summary;
  const current = run?.traversalId === traversalId ? run : null;
  const reviewedChange = { traversalId, runId: current?.runId ?? null, headRevision, diffDigest };
  const unanswered = current?.unanswered && { reviewsUnanswered: current.unanswered };
  if (!current) return { reviewedChange, review: "not_started" };
  const { answer, phase, refusal, runId } = current;
  if ((current.coveredHead ?? current.headRevision) !== headRevision) {
    // An unproved join keeps the warning about the earlier commit.
    const objected =
      phase === "completed" && answer?.answer === "ask_owner" && answer.headRevision === current.headRevision;
    if (objected)
      return {
        reviewedChange,
        review: "ask_owner",
        reviewReasons: answer.reasons.map(({ code }) => code),
        ...unanswered,
      };
    // A change with one reviewer names no focus. The join must not hide that its only review is missing.
    const silent = phase === "completed" && !answer && !refusal && { reviewsUnanswered: ["change"] };
    return { reviewedChange, review: refusal?.decision ?? "joined", ...(unanswered ?? silent) };
  }
  if (
    phase === "completed" &&
    validateReviewAnswer(answer) &&
    answer.headRevision === current.headRevision &&
    (!refusal || answer.answer === "ask_owner") &&
    answer.diffDigest === diffDigest &&
    (answer.answer === "approve") === (answer.reasons.length === 0)
  ) {
    bundle.items.push({
      variant: "other",
      digest: fingerprint(current.other ? [answer, current.other] : answer),
      ref: {
        projectId,
        kind: "agent_review",
        id: runId,
        labels: bundle.labels,
        schemaId: "urn:factory:session:ReviewAnswer:1",
        provenanceRef: traversalId,
      },
    });
    if (original)
      bundle.items.push({
        variant: "other",
        digest: fingerprint(original),
        ref: {
          projectId,
          kind: "review_after_clean_join",
          id: summary.headRevision,
          labels: bundle.labels,
          provenanceRef: runId,
          schemaId: "urn:factory:ship:ChangeSummary:1",
        },
      });
    const reviewReasons = answer.reasons.map(({ code }) => code);
    return { reviewedChange, review: answer.answer, ...(reviewReasons.length && { reviewReasons }), ...unanswered };
  }
  const review = refusal?.diffDigest === diffDigest ? refusal.decision : "unanswered";
  return { reviewedChange, review, ...unanswered };
}

/** A named source is returned instead of a partial set of facts. */
export async function bind(
  input: GateAssessmentInput,
  data: ShipSnapshot | null,
  host: GateHost,
): Promise<Bound | string> {
  if (!data?.operation) return "operation";
  const { source, operation } = data;
  if (!source) return "shipSource";
  if (!isJson(operation)) return "operation";
  if (!isJson(data.steps)) return "steps";
  const { proposal, state, bindingDigest, mergeDenied } = operation;
  const { operationKey, scope } = input;
  if (
    !proposal?.scope ||
    typeof mergeDenied !== "boolean" ||
    proposal.operationKey !== operationKey ||
    (proposal.effectClass !== "merge" && proposal.effectClass !== "open_pr") ||
    fingerprint(proposal.scope) !== fingerprint(scope) ||
    !validateDigest(bindingDigest)
  )
    return "operation";
  const diagnosis =
    proposal.effectClass === "merge" &&
    mergeDenied &&
    (state === "needs_owner" || state === "refused" || state === "in_progress" || state === "superseded_by_route");
  const singleMerge = proposal.effectClass === "merge" && proposal.steps?.length === 1;
  if (!diagnosis && (state !== "planned" || (mergeDenied && !singleMerge))) return "operationState";
  const plan =
    proposal.effectClass === "open_pr"
      ? matchPlan(scope, proposal, source, "publication")
      : matchMerge(scope, proposal, source);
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

  const bound = await bindInputs(
    input,
    data,
    host,
    diagnosis ? "diagnosis" : singleMerge ? "before_merge" : "before_push",
  );
  return typeof bound === "string" ? bound : { ...bound, steps, bindingDigest, diagnosis };
}

export async function bindInputs(
  input: GateAssessmentInput,
  data: GateInputs,
  host: GateHost,
  mode: Observation = "before_push",
): Promise<Omit<Bound, "steps" | "bindingDigest" | "diagnosis"> | string> {
  const { operationKey, scope } = input;
  for (const [name, value] of Object.entries(data)) {
    if (!isJson(value)) return name;
  }
  const { source, summary, changeSet, policy, settings, declaredScope, actor, evidence } = data;
  if (!source) return "shipSource";
  if (declaredScope === undefined) return "declaredScope";
  if (
    declaredScope &&
    (!Array.isArray(declaredScope.globs) ||
      !Array.isArray(declaredScope.contractTests) ||
      !Array.isArray(declaredScope.evidenceRefs))
  )
    return "declaredScope";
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

  const labels = joinLabels(changeSet.labels, summary.labels);
  if (!Array.isArray(evidence) || evidence.some((e) => !validateContract("urn:factory:common:Ref:1", e?.ref).ok))
    return "evidence";
  const bundle = {
    operationKey,
    items: [...evidence],
    labels: evidence.reduce((all, item) => joinLabels(all, item.ref.labels), labels),
  };
  if (
    !validateContract("urn:factory:security:ApprovalEvidenceBundle:1", bundle, { projectId: scope.projectId }).ok ||
    !evidence.some((e) => e.variant === "diff" && e.ref.id === summary.diffRef && e.digest === summary.diffDigest)
  )
    return "evidence";

  if (data.reviewer !== null && !validateId(data.reviewer?.traversalId)) return "reviewer";
  const review = data.reviewer && reviewOf(data.reviewer, summary, bundle, scope.projectId);
  const ownerInput = ownerFacts(data.ownerInput);
  if (!ownerInput) return "ownerInput";
  const observed = await observe(host, data, mode);
  if (typeof observed === "string") return observed;
  const paths = summary.files.map((file) => file.path);
  const hits = matchProtected(paths, policy.protectedPaths);
  const oneWay = matchProtected(paths, [...STORED_DATA, ...policy.oneWayPaths]);
  // The approval names the files of the summary, so the rules must have seen each of them.
  const critical = markInputs(data.critical, paths, policy.oneWayPaths);
  if (!critical) return "changedFiles";
  const named = matchProtected(
    data.critical.files.map((file) => file.path),
    [...policy.oneWayPaths, ...data.critical.paths],
  );
  const facts: AssessmentFacts = {
    projectPaths: [...new Set(named.map((hit) => hit.path))],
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
    ...ownerInput,
    ...review,
    amendments: data.amendments,
    justifications: data.justifications,
    evidenceRefs: [...new Set(bundle.items.map((e) => e.ref.id))],
  };
  for (const [name, value] of Object.entries(facts)) {
    if (value === undefined) return name;
  }
  return {
    facts,
    baseRevision,
    bundle,
    actor,
    settingsId: settings.snapshotId,
    policyVersion: policy.version,
    critical,
  };
}
