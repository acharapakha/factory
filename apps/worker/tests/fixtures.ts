import { readFileSync } from "node:fs";
import {
  validateAssignmentId,
  validateEffectProposal,
  validateIntakeRecord,
  validateProjectId,
  validateRunId,
  validateSettingsSnapshotResult,
} from "@acharapakha/factory-contracts";

export function fixture<T>(file: string, validate: (value: unknown) => value is T): T {
  const { value }: { value: unknown } = JSON.parse(
    readFileSync(new URL(`../../../packages/contracts/fixtures/valid/${file}.json`, import.meta.url), "utf8"),
  );
  if (!validate(value)) throw new Error(file);
  return value;
}
export const snapshot = fixture("settings/SettingsSnapshotResult/machine", validateSettingsSnapshotResult);
export const intake = fixture("intake/IntakeRecord/admitted", validateIntakeRecord);
export const proposal = fixture("effects/EffectProposal/one-step", validateEffectProposal);
const projectId = "11111111-aaaa-4111-8111-111111111111";
const assignmentId = "writer";
const runId = "writer-run";
if (!validateProjectId(projectId) || !validateAssignmentId(assignmentId) || !validateRunId(runId))
  throw new Error("invalid worker test ids");
export const ids = { projectId, assignmentId, runId };
export const service = { kind: "service" as const, instanceId: "instance", actorId: "worker" };
