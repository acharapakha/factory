import {
  type EffectProposal,
  validateActorRef,
  validateDigest,
  validateEffectProposal,
  validateId,
  validateInstant,
  validateOperationState,
  validateStepScopeFacts,
} from "@acharapakha/factory-contracts";
import type { ChecksOnHeadFact } from "@acharapakha/factory-ports/code-host";
import type { BrokerOperation } from "./activities/types.ts";

/** A required check that was skipped or neutral also counts as red. A suite can fail without a job. */
function plainFailure(fact: ChecksOnHeadFact | undefined, required: readonly string[]) {
  if (fact?.status !== "known" || fact.checks?.overall !== "failed") return false;
  const { entries, failedSuites = [] } = fact.checks;
  if (!Array.isArray(entries) || !Array.isArray(failedSuites) || !Array.isArray(required)) return false;
  if (failedSuites.some((suite) => suite?.conclusion !== "failure")) return false;
  let failed = failedSuites.length > 0;
  for (const entry of entries) {
    if (entry?.status !== "completed") return false;
    const { name, conclusion } = entry;
    if (conclusion === "success") continue;
    if ((conclusion === "skipped" || conclusion === "neutral") && !required.includes(name)) continue;
    if (conclusion !== "failure") return false;
    failed = true;
  }
  return failed;
}

/** The latest red reading sets the duration, but a new run never restarts the clock. */
export function redUntil({ redSince, source }: BrokerOperation, fact: ChecksOnHeadFact | undefined) {
  if (redSince === undefined) return undefined;
  return Date.parse(redSince) + (plainFailure(fact, source.requiredChecks) ? 5 : 30) * 60_000;
}

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const all = (value: unknown, valid: (entry: Record<string, unknown>) => boolean) =>
  Array.isArray(value) && value.every((entry) => record(entry) && valid(entry));
const text = (value: unknown) => typeof value === "string";
const optional = (value: unknown, valid: (value: unknown) => boolean) => value === undefined || valid(value);
const count = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value > 0;

/** The dependency order is fixed before the broker records a proposal. */
export function operationKind({ effectClass, steps, onPartial }: EffectProposal) {
  if (onPartial !== "complete_forward") return null;
  const [first, second, third] = steps;
  if (!first || first.dependsOn.length) return null;
  if (steps.length === 1)
    return effectClass === "merge" && first.stepId === "merge" && first.actionContract === "merge" ? "merge" : null;
  if (
    first.stepId !== "push" ||
    first.actionContract !== "git_push" ||
    second?.stepId !== "pr" ||
    (second.actionContract !== "open_pr" && second.actionContract !== "update_pr") ||
    second.dependsOn.length !== 1 ||
    second.dependsOn[0] !== "push"
  )
    return null;
  if (steps.length === 2 && effectClass === "open_pr") return "publication";
  return steps.length === 3 &&
    effectClass === "merge" &&
    third?.stepId === "merge" &&
    third.actionContract === "merge" &&
    third.dependsOn.length === 1 &&
    third.dependsOn[0] === "pr"
    ? "ship"
    : null;
}

// Only this feature writes these bodies, and storage compares one with its own columns before use.
export function isOperation(body: unknown): body is BrokerOperation {
  if (!record(body)) return false;
  const { operationId, proposal, plan, source, bindingDigest, steps, attempts, observations } = body;
  const { verifiedPrNumber, redSince, failedChecks, pushAnswer } = body;
  return (
    validateId(operationId) &&
    validateEffectProposal(proposal) &&
    record(plan) &&
    validateOperationState(plan.tag) &&
    all(plan.steps, ({ stepKey, receipt }) => text(stepKey) && record(receipt) && text(receipt.tag)) &&
    record(source) &&
    record(source.repo) &&
    text(source.repo.owner) &&
    text(source.repo.name) &&
    (source.openPr === null || count(source.openPr)) &&
    optional(verifiedPrNumber, count) &&
    optional(body.viaQueue, (v) => typeof v === "boolean") &&
    optional(body.queued, (v) => v === true && body.viaQueue === true) &&
    optional(redSince, validateInstant) &&
    optional(
      pushAnswer,
      (a) =>
        record(a) &&
        (a.answer === "accept" || a.answer === "by-hand") &&
        text(a.commit) &&
        validateActorRef(a.owner) &&
        validateInstant(a.at) &&
        validateId(a.decisionRef) &&
        validateId(a.evidenceRef),
    ) &&
    optional(failedChecks, (checks) =>
      all(checks, ({ name, kind, appId, times }) => text(name) && text(kind) && optional(appId, count) && count(times)),
    ) &&
    validateDigest(bindingDigest) &&
    all(steps, ({ action, facts }) => text(action) && validateStepScopeFacts(facts)) &&
    all(
      attempts,
      ({ request, receipt, answer, refusal }) =>
        record(request) &&
        optional(
          refusal,
          (r) =>
            record(r) &&
            text(r.reason) &&
            optional(r.tested, (t) => record(t) && text(t.headSha) && text(t.overall)) &&
            optional(
              r.snapshot,
              (s) => record(s) && validateStepScopeFacts(s.facts) && (s.live === null || record(s.live)),
            ),
        ) &&
        optional(
          receipt,
          (r) => record(r) && optional(r.prNumber, count) && optional(r.mergeCommitSha, (sha) => validateId(sha)),
        ) &&
        optional(answer, (a) => record(a) && optional(a.recoveryRef, (ref) => validateId(ref))),
    ) &&
    all(
      observations,
      ({ stepId, result, observation }) =>
        text(stepId) &&
        record(result) &&
        optional(observation, (o) => record(o) && record(o.evidence) && optional(o.evidence.prNumber, count)),
    )
  );
}

/** Status and owner recovery can also read older records. A dispatch or proof needs the exact plan. */
export function matchesPlan(body: BrokerOperation) {
  const { proposal, plan, steps, source } = body;
  const kind = operationKind(proposal);
  return (
    kind !== null &&
    plan.effectClass === proposal.effectClass &&
    plan.onPartial === proposal.onPartial &&
    plan.operationKey === proposal.operationKey &&
    plan.inputDigest === proposal.inputDigest &&
    plan.steps.length === proposal.steps.length &&
    steps.length === proposal.steps.length &&
    (kind !== "merge" ||
      (source.openPr === body.verifiedPrNumber &&
        source.expectedOldRevision === source.headRevision &&
        validateDigest(source.expectedPreviousRepresentationDigest))) &&
    proposal.steps.every(({ stepId, actionContract, destination, dependsOn, targetRef }, i) => {
      const row = plan.steps[i];
      const snapshot = steps[i];
      return (
        row?.stepKey === stepId &&
        row.receipt.stepKey === stepId &&
        Array.isArray(row.dependsOn) &&
        row.dependsOn.length === dependsOn.length &&
        row.dependsOn[0] === dependsOn[0] &&
        snapshot?.facts.stepId === stepId &&
        snapshot.facts.operationKey === proposal.operationKey &&
        snapshot.facts.artifactRevision === source.headRevision &&
        snapshot.facts.action === actionContract &&
        snapshot.action === actionContract &&
        destination.effectClass === actionContract &&
        destination.targetRef === targetRef &&
        snapshot.destination?.effectClass === actionContract &&
        snapshot.destination.targetRef === targetRef
      );
    })
  );
}
