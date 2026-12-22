import { isAbsolute } from "node:path";
import {
  type Destination,
  type EffectProposal,
  type EffectStepPlan,
  type StepScopeFacts,
  validateContract,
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
  type ChecksSummary,
  type CodeHostLiveFacts,
  GIT_BRANCH_NAME,
  GIT_OBJECT_ID,
} from "@acharapakha/factory-ports/code-host";
import { Refusal, required } from "./records.ts";
import type { BrokerDependencies, ShipSource, Snapshot } from "./types.ts";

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

export function listed(deps: BrokerDependencies, source: Pick<ShipSource, "repo">) {
  return deps.repositories.some((r) => r.owner === source.repo.owner && r.name === source.repo.name);
}

export function sourceProblem(deps: BrokerDependencies, source: ShipSource) {
  const { repo, branch, headRevision, baseBranch, baseRevision, mirror, expectedOldRevision, openPr } = source;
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
    (openPr !== null && (!Number.isSafeInteger(openPr) || openPr < 1))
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
      live?.triggers_executor.status === "known"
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

function checkStatus({ overall, entries }: ChecksSummary, requiredChecks: readonly string[]) {
  if (overall === "failed") return "red";
  if (overall === "pending") return "running";
  if (overall !== "green") return "missing";
  const required = entries.filter((e) => requiredChecks.includes(e.name));
  if (required.some((e) => e.status === "completed" && e.conclusion !== "success" && e.conclusion !== "pending"))
    return "red";
  if (required.some((e) => e.status !== "completed" || e.conclusion === "pending")) return "running";
  if (
    !entries.some((e) => e.status === "completed" && e.conclusion === "success") ||
    requiredChecks.some((name) => !required.some((e) => e.name === name))
  )
    return "missing";
  return "green";
}

export async function inspect(
  deps: BrokerDependencies,
  proposal: EffectProposal,
  step: EffectStepPlan,
  source: ShipSource,
  prNumber = source.openPr,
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
      ...(prNumber === null ? {} : { prNumber }),
    })
    .catch(() => null);
  const live = read?.ok ? read.value : null;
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
  const render = push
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
      ? fingerprint([targetRef, headRevision, source.mergeMethod, source.requiredChecks, rendered?.digest])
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
    facts.checks = { status: checkStatus(checks.checks, source.requiredChecks), evidenceRef: factsRevision };
  }
  if (!validateContract("urn:factory:effects:StepScopeFacts:1", facts).ok) throw new Refusal("invalid_step_facts");
  return { facts, destination, decision, action, live, ...(rendered ? { rendered } : {}) };
}
