import { isAbsolute } from "node:path";
import {
  type Destination,
  type EffectProposal,
  type EffectStepPlan,
  type StepScopeFacts,
  validateContract,
  validateDigest,
} from "@acharapakha/factory-contracts";
import { digest, type JsonValue } from "@acharapakha/factory-contracts/digest";
import { checkDeclaration, confidentialityCell, decide, integrityCell } from "@acharapakha/factory-domain/policy";
import { GIT_BRANCH_NAME, GIT_OBJECT_ID, host_unreadable, unreadForNow } from "@acharapakha/factory-ports/code-host";
import { isOperation, matchesPlan } from "../stored-operation.ts";
import { Refusal, required } from "./records.ts";
import type { BrokerDependencies, BrokerOperation, ShipSource, Snapshot } from "./types.ts";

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
    "outside",
    source,
    steps.map(({ action, facts }) => [action, facts.targetRef, facts.audience, facts.finalRepresentationDigest]),
  ]);
}

/** Only for reading proofs written when the approval covered readers and workflow jobs. */
function legacyBinding(source: BrokerOperation["source"], steps: Snapshot[]) {
  return fingerprint([
    source,
    steps.map((s) => [
      s.action,
      s.destination.reach,
      s.facts.targetRef,
      s.facts.audience,
      s.facts.finalRepresentationDigest,
      s.live && "triggers_executor" in s.live ? s.live.triggers_executor : null,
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
      (body.bindingDigest === bindingOf(source, steps) || body.bindingDigest === legacyBinding(source, steps))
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

const CHECK_STATUS = { green: "green", failed: "red", pending: "running", none: "missing" } as const;

const BOUND = ["repo_visibility", "ref_state", "headIncludesBase", "pr_state"] as const;

export async function inspect(
  deps: BrokerDependencies,
  proposal: EffectProposal,
  step: EffectStepPlan,
  source: ShipSource,
): Promise<Snapshot> {
  const { repo, branch, baseBranch, headRevision, openPr: prNumber } = source;
  const action = deps.host.manifest().find((d) => d.effectClass === step.destination.effectClass)?.effectClass;
  if (!action) throw new Refusal("unsupported_effect");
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
  if (!read || unreadForNow(read, BOUND)) throw new host_unreadable("The code host can't be read now");
  return snapshotOf(deps, proposal, step, source, read.ok ? read.value : null);
}

export function snapshotOf(
  deps: BrokerDependencies,
  proposal: EffectProposal,
  step: EffectStepPlan,
  source: ShipSource,
  live: Snapshot["live"],
): Snapshot {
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
  const factsRevision = fingerprint([proposal.operationKey, step.stepId, live]);
  const checkedAt = new Date(live?.checkedAtMs ?? deps.clock.now()).toISOString();
  const reach = "outside";
  const audience = fingerprint(["outside", deps.connectorInstanceId, repo.owner, repo.name]);
  const destination: Destination = {
    connectorInstanceId: deps.connectorInstanceId,
    effectClass: action,
    targetRef: step.targetRef,
    audience,
    reach,
    shipping: declaration.shipping,
    factsRevision,
    checkedAt,
    triggersExecutor: "unknown",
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
