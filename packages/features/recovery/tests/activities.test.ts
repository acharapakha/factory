import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ActivityContractError,
  validateContract,
  validateProjectId,
  validateRunId,
} from "@acharapakha/factory-contracts";
import { ingestJournal, recoveryActivities } from "@acharapakha/factory-features/recovery/activities";
import { ApplicationFailure } from "@temporalio/activity";

function projectId(value: string) {
  assert.ok(validateProjectId(value));
  return value;
}
function runId(value: string) {
  assert.ok(validateRunId(value));
  return value;
}

const PROJECT_1 = projectId("proj-1");
const RUN_1 = runId("run-1");

function isNonRetryableCode(error: unknown, code: string): boolean {
  if (error instanceof ActivityContractError) return error.code === code && error.nonRetryable === true;
  if (error instanceof ApplicationFailure) return error.type === code && error.nonRetryable === true;
  return false;
}

// Why: RunWorkflow loops until recovery.ingestJournal.v1 reports complete with matching scope and no rejected entries.
test("recovery.ingestJournal.v1 returns complete with empty entries for project and run scopes", async () => {
  const perRun = await recoveryActivities["recovery.ingestJournal.v1"]({
    projectId: PROJECT_1,
    runId: RUN_1,
  });
  assert.deepEqual(perRun, {
    projectId: PROJECT_1,
    runId: RUN_1,
    status: "complete",
    entries: [],
  });
  assert.ok(validateContract("urn:factory:recovery:IngestionDisposition:1", perRun).ok);

  const perProject = await recoveryActivities["recovery.ingestJournal.v1"]({
    projectId: PROJECT_1,
  });
  assert.deepEqual(perProject, {
    projectId: PROJECT_1,
    status: "complete",
    entries: [],
  });
  assert.equal("runId" in perProject, false);
  assert.deepEqual(ingestJournal({ projectId: PROJECT_1 }), perProject);
});

// Why: malformed ingest requests must fail closed with non-retryable invalid_request instead of retrying forever.
test("recovery.ingestJournal.v1 rejects malformed inputs non-retryably", async () => {
  await assert.rejects(
    () =>
      Promise.resolve(Reflect.apply(recoveryActivities["recovery.ingestJournal.v1"], undefined, [{ projectId: "" }])),
    (err: unknown) => isNonRetryableCode(err, "invalid_request"),
  );
  await assert.rejects(
    () =>
      Promise.resolve(
        Reflect.apply(recoveryActivities["recovery.ingestJournal.v1"], undefined, [
          { projectId: "proj-1", extra: true },
        ]),
      ),
    (err: unknown) => isNonRetryableCode(err, "invalid_request"),
  );
});
