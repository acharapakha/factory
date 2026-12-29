import { describe, expect, it } from "bun:test";
import {
  ActivityContractError,
  validateContract,
  validateProjectId,
  validateRunId,
} from "@acharapakha/factory-contracts";
import { ingestJournal, recoveryActivities } from "@acharapakha/factory-features/recovery/activities";
import { ApplicationFailure } from "@temporalio/activity";

function projectId(value: string) {
  if (!validateProjectId(value)) expect.unreachable();
  return value;
}
function runId(value: string) {
  if (!validateRunId(value)) expect.unreachable();
  return value;
}

const PROJECT_1 = projectId("proj-1");
const RUN_1 = runId("run-1");

function isNonRetryableCode(error: unknown, code: string): boolean {
  if (error instanceof ActivityContractError) return error.code === code && error.nonRetryable === true;
  if (error instanceof ApplicationFailure) return error.type === code && error.nonRetryable === true;
  return false;
}

describe("activities", () => {
  // Why: RunWorkflow loops until recovery.ingestJournal.v1 reports complete with matching scope and no rejected entries.
  it("recovery.ingestJournal.v1 returns complete with empty entries for project and run scopes", async () => {
    const perRun = await recoveryActivities["recovery.ingestJournal.v1"]({
      projectId: PROJECT_1,
      runId: RUN_1,
    });
    expect(perRun).toStrictEqual({
      projectId: PROJECT_1,
      runId: RUN_1,
      status: "complete",
      entries: [],
    });
    if (!validateContract("urn:factory:recovery:IngestionDisposition:1", perRun).ok) expect.unreachable();

    const perProject = await recoveryActivities["recovery.ingestJournal.v1"]({
      projectId: PROJECT_1,
    });
    expect(perProject).toStrictEqual({
      projectId: PROJECT_1,
      status: "complete",
      entries: [],
    });
    if ("runId" in perProject !== false) expect.unreachable();
    expect(ingestJournal({ projectId: PROJECT_1 })).toStrictEqual(perProject);
  });

  // Why: malformed ingest requests must fail closed with non-retryable invalid_request instead of retrying forever.
  it("recovery.ingestJournal.v1 rejects malformed inputs non-retryably", async () => {
    await expect(
      (() =>
        Promise.resolve(
          Reflect.apply(recoveryActivities["recovery.ingestJournal.v1"], undefined, [{ projectId: "" }]),
        ))(),
    ).rejects.toThrow(expect.toSatisfy((err: unknown) => isNonRetryableCode(err, "invalid_request")));
    await expect(
      (() =>
        Promise.resolve(
          Reflect.apply(recoveryActivities["recovery.ingestJournal.v1"], undefined, [
            { projectId: "proj-1", extra: true },
          ]),
        ))(),
    ).rejects.toThrow(expect.toSatisfy((err: unknown) => isNonRetryableCode(err, "invalid_request")));
  });
});
