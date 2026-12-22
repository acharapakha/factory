// Branded IDs for tests, made the only way the kernel allows: through the contracts validators.

import { validateAssignmentId, validateItemId, validateProjectId, validateRunId } from "@acharapakha/factory-contracts";
import type { AssignmentId, ItemId, ProjectId, RunId } from "@acharapakha/factory-kernel";

function checked<T>(validate: (data: unknown) => data is T, value: string): T {
  if (!validate(value)) throw new Error(`test id ${JSON.stringify(value)} is not valid`);
  return value;
}

export const itemId = (value: string): ItemId => checked(validateItemId, value);
export const projectId = (value: string): ProjectId => checked(validateProjectId, value);
export const assignmentId = (value: string): AssignmentId => checked(validateAssignmentId, value);
export const runId = (value: string): RunId => checked(validateRunId, value);
