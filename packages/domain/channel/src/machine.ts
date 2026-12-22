import type { Fence, LogicalTurn } from "@acharapakha/factory-contracts";
import { err, ok } from "@acharapakha/factory-contracts/kernel";

export type InvalidTransition = "invalid_transition";

export function reject<S, E>(state: S, event: E) {
  return err({ rejected: "invalid_transition" as const, state, event });
}

export function next<S, F = never>(state: S, effects: readonly F[] = []) {
  return ok({ state, effects });
}

export function sameFence(a: Fence | undefined, b: Fence | undefined): boolean {
  return (
    a !== undefined &&
    b !== undefined &&
    a.runId === b.runId &&
    a.attemptId === b.attemptId &&
    a.generation === b.generation
  );
}

export function sameTurn(a: LogicalTurn, b: LogicalTurn): boolean {
  return a.projectId === b.projectId && a.assignmentId === b.assignmentId && a.logicalTurnSeq === b.logicalTurnSeq;
}
