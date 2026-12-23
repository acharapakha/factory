import { isDeepStrictEqual } from "node:util";
import type { Scope, StepDisposition } from "@acharapakha/factory-contracts";
import { applyStepEvent, type StepEvent } from "@acharapakha/factory-domain/effects";
import type { BrokerOperation, BrokerTransaction } from "./types.ts";

export class Refusal extends Error {}

export function required<T>(value: T | undefined | null, code: string): T {
  if (value == null) throw new Refusal(code);
  return value;
}

export function operation(tx: BrokerTransaction, input: { operationId: string; scope: Scope }) {
  const op = required(tx.operation, "unknown_operation");
  if (op.operationId !== input.operationId || !isDeepStrictEqual(op.proposal.scope, input.scope))
    throw new Refusal("scope_mismatch");
  return op;
}

export function step(op: BrokerOperation, stepId: string) {
  return required(
    op.steps.find((s) => s.facts.stepId === stepId),
    "unknown_step",
  );
}

export function receipt(op: BrokerOperation, stepId: string) {
  return required(
    op.plan.steps.find((s) => s.stepKey === stepId),
    "unknown_step",
  ).receipt;
}

export function move(op: BrokerOperation, stepId: string, event: StepEvent) {
  const result = applyStepEvent(op.plan, stepId, event);
  if (!result.ok) throw new Refusal(result.error.rejected);
  op.plan = result.value.plan;
  return result.value.effects;
}

export function disposition(op: BrokerOperation, stepId: string): StepDisposition {
  const receiptState = receipt(op, stepId).tag;
  const observationRefs = op.observations.filter((o) => o.stepId === stepId).map((o) => o.ref);
  const proof = observationRefs.at(-1);
  return {
    operationId: op.operationId,
    stepId,
    receiptState,
    observationRefs,
    ...(receiptState === "verified" && proof ? { completionEvidenceRef: proof } : {}),
  };
}
