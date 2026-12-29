import { isAbsolute } from "node:path";
import { isDeepStrictEqual } from "node:util";
import {
  type Destination,
  type EffectProposal,
  type EffectStepPlan,
  type StepScopeFacts,
  validateContract,
  validateDigest,
} from "@acharapakha/factory-contracts";
import { digest, type JsonValue } from "@acharapakha/factory-contracts/digest";
import {
  checkDeclaration,
  confidentialityCell,
  decide,
  integrityCell,
  type LiveFacts,
  reachOf,
} from "@acharapakha/factory-domain/policy";
import {
  type CodeHostLiveFacts,
  GIT_BRANCH_NAME,
  GIT_OBJECT_ID,
  unreadForNow,
} from "@acharapakha/factory-ports/code-host";
import { isOperation, matchesPlan } from "../stored-operation.ts";
import { Refusal, required } from "./records.ts";
import type { BrokerDependencies, BrokerOperation, DispatchSnapshot, ShipSource, Snapshot } from "./types.ts";

function json(value: unknown): value is JsonValue {
  return (
    value === null ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean" ||
    (typeof value === "object" && Object.values(value).every(json))
  );
}

export function fingerprint(value: unknown) {
  if (!json(value)) throw new Refusal("invalid_fact");
  return digest(value);
}

export function bindingOf(source: Omit<ShipSource, "mirror">, steps: Snapshot[]) {
  return fingerprint([
    source,
    steps.map((s) => [
      s.action,
      s.destination.reach,
      s.facts.targetRef,
      s.facts.audience,
      s.facts.finalRepresentationDigest,
      s.live?.triggers_executor ?? null,
      s.action === "update_pr" && s.live?.pr_state.status === "known" ? s.live.pr_state.pr.representationDigest : null,
    ]),
  ]);
}

/** The proof must name the source that was bound to this operation for approval. */
export function isBoundOperation(body: unknown): body is BrokerOperation {
  if (!isOperation(body) || !matchesPlan(body)) return false;
  const { proposal, source, steps } = body;
  try {
    return (
      body.operationId === digest([proposal.scope.projectId, proposal.operationKey]) &&
      body.bindingDigest === bindingOf(source, steps)
    );
  } catch {
    return false;
  }
}

/** A separate merge approves the text already published, even if rendering it today would change it. */
export function mergeDigest(
  proposal: EffectProposal,
  source: Omit<ShipSource, "mirror">,
  rendered: Snapshot["rendered"],
) {
  const digest = proposal.steps.length === 1 ? source.expectedPreviousRepresentationDigest : rendered?.digest;
  if (!validateDigest(digest)) throw new Refusal("missing_render");
  return digest;
}

export function listed(deps: Pick<BrokerDependencies, "repositories">, source: Pick<ShipSource, "repo">) {
  return deps.repositories.some((r) => r.owner === source.repo.owner && r.name === source.repo.name);
}

export function sourceProblem(deps: BrokerDependencies, source: ShipSource) {
  const { repo, branch, headRevision, baseBranch, baseRevision, mirror, expectedOldRevision, openPr } = source;
  const previous = source.expectedPreviousRepresentationDigest;
  if (!listed(deps, source)) return "repository_not_allowed";
  if (
    branch === baseBranch ||
    branch === repo.defaultBranch ||
    deps.repositories.some((r) => r.owner === repo.owner && r.name === repo.name && r.defaultBranch === branch)
  )
    return "base_branch_push";
  if (
    !GIT_BRANCH_NAME.test(branch) ||
    !GIT_BRANCH_NAME.test(baseBranch) ||
    !GIT_OBJECT_ID.test(headRevision) ||
    !GIT_OBJECT_ID.test(baseRevision) ||
    (expectedOldRevision !== null && !GIT_OBJECT_ID.test(expectedOldRevision)) ||
    (openPr !== null && (!Number.isSafeInteger(openPr) || openPr < 1)) ||
    (source.previousBaseSha !== undefined && (openPr === null || !GIT_OBJECT_ID.test(source.previousBaseSha))) ||
    (openPr === null ? previous !== undefined : expectedOldRevision === null || !validateDigest(previous))
  )
    return "invalid_target";
  if (!mirror || !isAbsolute(mirror.path) || mirror.headSha !== headRevision) return "mirror_not_on_host";
  return undefined;
}

function paths(
  deps: BrokerDependencies,
  live: CodeHostLiveFacts | null,
  destination: LiveFacts["destination"],
): LiveFacts {
  const hooks = live?.integrations;
  const visibility = live?.repo_visibility;
  return {
    destination,
    repo_visibility:
      visibility?.status === "known" && visibility.visibility !== "internal" ? visibility.visibility : "unknown",
    audience: live?.audience.status === "known" ? deps.audience(live.audience) : "unknown",
    triggers_executor:
      live?.triggers_executor.status === "known" &&
      !live.triggers_executor.listeners?.incomplete &&
      !live.triggers_executor.listeners?.files.length
        ? live.triggers_executor.triggeredJobs.map((job) => deps.runner(job))
        : "unknown",
    integrations:
      hooks?.status !== "known"
        ? "unknown"
        : [...hooks.webhooks.filter((h) => h.active), ...hooks.appInstallations].map(() => ({
            listedRunner: false,
            probeCurrent: "unknown",
            destinationsInside: "unknown",
          })),
  };
}

const CHECK_STATUS = { green: "green", failed: "red", pending: "running", none: "missing" } as const;

/** After a push the pull request can still name the old commit even though the branch proves the new one. */
export function laggingHead({ action, facts, live }: Snapshot) {
  return (
    action === "update_pr" &&
    facts.branchHead === facts.artifactRevision &&
    live?.pr_state.status === "known" &&
    live.pr_state.pr.headSha !== facts.branchHead
  );
}

export function laggingBase({ action, live }: Snapshot, { previousBaseSha, baseRevision }: Omit<ShipSource, "mirror">) {
  return (
    action !== "git_push" &&
    previousBaseSha !== undefined &&
    previousBaseSha !== baseRevision &&
    live?.pr_state.status === "known" &&
    live.pr_state.pr.baseSha === previousBaseSha
  );
}

/**
 * Whether a fact the step depends on couldn't be read. That says nothing about the target: it is neither a change nor a
 * reason to refuse. Who sees the repository may stay unknown as it was when the owner approved. The jobs may be
 * unknown for a lasting reason. Whether that is still what the owner approved is decided with the other changes.
 */
export function unread(current: DispatchSnapshot, planned: Snapshot, { source, viaQueue }: BrokerOperation) {
  const { live, action } = current;
  if (!live || laggingHead(current) || (!viaQueue && laggingBase(current, source))) return true;
  const { repo_visibility, ref_state, headIncludesBase, pr_state, checks_on_head } = live;
  const needed = [
    repo_visibility,
    ref_state,
    ...(viaQueue || current.queuePushBase !== undefined ? [] : [headIncludesBase]),
    pr_state,
    ...(action === "merge" ? [checks_on_head] : []),
  ];
  if (needed.some(({ status }) => status === "unknown")) return true;
  if (unreadForNow({ ok: true, value: live }, ["triggers_executor"])) return true;
  return (["audience", "integrations"] as const).some(
    (name) => live[name].status === "unknown" && !isDeepStrictEqual(live[name], planned.live?.[name]),
  );
}

/** What a proposal binds or shows. Before the push there is nothing to learn from the checks. */
const BOUND = [
  "repo_visibility",
  "audience",
  "integrations",
  "triggers_executor",
  "ref_state",
  "headIncludesBase",
  "pr_state",
] as const;

export async function inspect(
  deps: BrokerDependencies,
  proposal: EffectProposal,
  step: EffectStepPlan,
  source: ShipSource,
  prNumber = source.openPr,
  /** Called instead of going on without facts that may be there a moment later. */
  onHiccup?: () => never,
  prior?: Snapshot,
): Promise<Snapshot> {
  const { repo, branch, baseBranch, baseRevision, headRevision, labels } = source;
  const manifest = required(
    deps.host.manifest().find((d) => d.effectClass === step.destination.effectClass),
    "unsupported_effect",
  );
  const checked = checkDeclaration(manifest);
  const action = manifest.effectClass;
  if (
    !checked.ok ||
    action !== step.actionContract ||
    manifest.probe !== step.probeContract ||
    manifest.probe !== step.completionContract ||
    (action === "open_pr" && source.openPr !== null) ||
    (action === "update_pr" && source.openPr === null)
  )
    throw new Refusal("invalid_step_contract");
  const declaration = checked.value;
  const read = await deps.host
    .liveFacts({
      repo,
      branch,
      baseBranch,
      headSha: headRevision,
      effectClass: action,
      pushedCommitTree: { commitSha: headRevision, mirrorPath: required(source.mirror, "mirror_not_on_host").path },
      requiredChecks: source.requiredChecks,
      ...(prNumber === null ? {} : { prNumber }),
    })
    .catch(() => null);
  if (onHiccup && (!read || unreadForNow(read, BOUND))) onHiccup();
  let live = read?.ok ? read.value : null;
  // Refreshing a stored plan cannot add evidence to its approval or change its binding just because the host now supplies it.
  if (prior && !prior.live?.triggers_executor.workflowDigest && live?.triggers_executor.workflowDigest) {
    const { workflowDigest, ...triggers_executor } = live.triggers_executor;
    live = { ...live, triggers_executor };
  }
  const factsRevision = fingerprint([proposal.operationKey, step.stepId, live]);
  const checkedAt = new Date(live?.checkedAtMs ?? deps.clock.now()).toISOString();
  const reach = reachOf(declaration, paths(deps, live, source.destination));
  const audience = fingerprint([live?.repo_visibility ?? null, live?.audience ?? null, live?.integrations ?? null]);
  const jobs = live?.triggers_executor;
  const destination: Destination = {
    connectorInstanceId: deps.connectorInstanceId,
    effectClass: action,
    targetRef: step.targetRef,
    audience,
    reach,
    shipping: declaration.shipping,
    factsRevision,
    checkedAt,
    triggersExecutor: jobs?.status !== "known" ? "unknown" : jobs.triggeredJobs.length ? "yes" : "no",
  };
  const decision = decide(
    declaration.tier,
    confidentialityCell(labels, reach, { shipping: declaration.shipping, deliversToContext: false }),
    integrityCell(labels, declaration.shipping),
  );
  const push = action === "git_push";
  const merge = action === "merge";
  const suffix = push
    ? `:refs/heads/${branch}`
    : source.openPr === null
      ? `:${branch}->${baseBranch}`
      : `#${source.openPr}`;
  const object = `${repo.owner}/${repo.name}${suffix}`;
  const revision = push ? source.expectedOldRevision : merge ? baseRevision : headRevision;
  const targetRef = { system: deps.connectorInstanceId, object, ...(revision === null ? {} : { revision }) };
  const render =
    push || (merge && proposal.steps.length === 1)
      ? null
      : deps.host.render({
          destination,
          proposerLabels: { untrusted: labels.untrusted, sensitive: labels.sensitive },
          payload: { kind: "pr", head: branch, base: baseBranch, title: source.title, body: source.body },
        });
  if (render && (!render.ok || render.value.head !== branch || render.value.base !== baseBranch))
    throw new Refusal("render_failed");
  const rendered = render?.value;
  const ancestry = live?.headIncludesBase;
  const checks = live?.checks_on_head;
  const ref = live?.ref_state;
  const facts: StepScopeFacts = {
    operationKey: proposal.operationKey,
    stepId: step.stepId,
    action,
    targetRef,
    audience,
    artifactRevision: headRevision,
    observedAt: checkedAt,
    finalRepresentationDigest: merge
      ? fingerprint([
          targetRef,
          headRevision,
          source.mergeMethod,
          source.requiredChecks,
          mergeDigest(proposal, source, rendered),
        ])
      : (rendered?.digest ?? fingerprint([targetRef, headRevision])),
    conditions: merge
      ? [
          { variant: "base_precondition", parameters: { base: baseRevision } },
          { variant: "ci_green", parameters: { head: headRevision } },
        ]
      : [],
  };
  if (ref?.status === "known" && ref.state === "present") facts.branchHead = ref.sha;
  if (
    ancestry?.status === "known" &&
    ancestry.headSha === headRevision &&
    ancestry.baseBranch === baseBranch &&
    ancestry.baseSha === baseRevision
  )
    facts.headIncludesBase = ancestry.includesBase;
  if (checks?.status === "known" && checks.checks.headSha === headRevision) {
    facts.checks = { status: CHECK_STATUS[checks.checks.overall], evidenceRef: factsRevision };
  }
  if (!validateContract("urn:factory:effects:StepScopeFacts:1", facts).ok) throw new Refusal("invalid_step_facts");
  return { facts, destination, decision, action, live, ...(rendered ? { rendered } : {}) };
}
