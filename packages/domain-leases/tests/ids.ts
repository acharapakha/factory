import assert from "node:assert/strict";
import { validateAssignmentId, validateAttemptId, validateItemId, validateRunId } from "@acharapakha/factory-contracts";

export function runId(id: string) {
  assert.ok(validateRunId(id));
  return id;
}

export function attemptId(id: string) {
  assert.ok(validateAttemptId(id));
  return id;
}

export function itemId(id: string) {
  assert.ok(validateItemId(id));
  return id;
}

export function assignmentId(id: string) {
  assert.ok(validateAssignmentId(id));
  return id;
}
