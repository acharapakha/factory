import {
  validateDigest,
  validateEffectProposal,
  validateId,
  validateOperationState,
  validateStepScopeFacts,
} from "@acharapakha/factory-contracts";
import type { BrokerOperation } from "./activities/types.ts";

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// Only this feature writes these bodies, and storage compares one with its own columns before use.
export function isOperation(body: unknown): body is BrokerOperation {
  if (!record(body)) return false;
  const { operationId, proposal, plan, source, bindingDigest, steps, attempts, observations } = body;
  return (
    validateId(operationId) &&
    validateEffectProposal(proposal) &&
    record(plan) &&
    validateOperationState(plan.tag) &&
    record(source) &&
    validateDigest(bindingDigest) &&
    Array.isArray(steps) &&
    steps.every((s) => record(s) && validateStepScopeFacts(s.facts)) &&
    Array.isArray(attempts) &&
    Array.isArray(observations)
  );
}
