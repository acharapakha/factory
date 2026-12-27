import {
  validateActorRef,
  validateDigest,
  validateEffectProposal,
  validateId,
  validateInstant,
  validateOperationState,
  validateStepScopeFacts,
} from "@acharapakha/factory-contracts";
import type { BrokerOperation } from "./activities/types.ts";

/** How long after its first failed check a merge waits for a new run. Only a person can start one. */
const RED_WAIT_MS = 30 * 60_000;

/** Until when a new run of the failed checks still counts, or undefined while none has failed. */
export const redUntil = ({ redSince }: Pick<BrokerOperation, "redSince">) =>
  redSince === undefined ? undefined : Date.parse(redSince) + RED_WAIT_MS;

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const all = (value: unknown, valid: (entry: Record<string, unknown>) => boolean) =>
  Array.isArray(value) && value.every((entry) => record(entry) && valid(entry));
const text = (value: unknown) => typeof value === "string";
const optional = (value: unknown, valid: (value: unknown) => boolean) => value === undefined || valid(value);
const count = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value > 0;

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
