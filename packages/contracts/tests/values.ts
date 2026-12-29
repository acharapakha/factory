import { expect } from "bun:test";
import { validateAttemptId, validateItemId, validateProjectId, validateRunId } from "../src/index.ts";

export function checked<T>(guard: (value: unknown) => value is T, value: unknown): T {
  if (!guard(value)) expect.unreachable(`invalid fixture for ${guard.name}`);
  return value;
}
export const projectId = checked(validateProjectId, "proj-1");
export const itemId = checked(validateItemId, "item-1");
export const runId = checked(validateRunId, "run-1");
export const attemptId = checked(validateAttemptId, "att-1");
