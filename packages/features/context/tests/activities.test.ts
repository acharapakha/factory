import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ActivityContractError,
  validateContract,
  validateProjectId,
  validateRunId,
} from "@acharapakha/factory-contracts";
import { contextActivities, recordSummary } from "@acharapakha/factory-features/context/activities";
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
const RUN_2 = runId("run-2");
const RUN_3 = runId("run-3");
const RUN_OTHER = runId("run-other");

function isNonRetryableCode(error: unknown, code: string): boolean {
  if (error instanceof ActivityContractError) return error.code === code && error.nonRetryable === true;
  if (error instanceof ApplicationFailure) return error.type === code && error.nonRetryable === true;
  return false;
}

// Why: completed runs reference the run's resultRef, while non-completed outcomes return a retry-stable summary ID.
test("context.recordSummary.v1 references outcome.resultRef when completed and stays deterministic across retries", async () => {
  const completed = await contextActivities["context.recordSummary.v1"]({
    projectId: PROJECT_1,
    runId: RUN_1,
    outcome: { variant: "completed", runId: RUN_1, resultRef: "result-42" },
  });
  assert.deepEqual(completed, { summaryId: "result-42" });
  assert.ok(validateContract("urn:factory:context:RecordSummaryResult:1", completed).ok);

  const cancelledReq = {
    projectId: PROJECT_1,
    runId: RUN_2,
    outcome: { variant: "cancelled" as const, runId: RUN_2 },
  };
  const firstCancelled = await contextActivities["context.recordSummary.v1"](cancelledReq);
  const secondCancelled = recordSummary(cancelledReq);
  assert.deepEqual(firstCancelled, secondCancelled);
  assert.ok(validateContract("urn:factory:context:RecordSummaryResult:1", firstCancelled).ok);

  const failed = await contextActivities["context.recordSummary.v1"]({
    projectId: PROJECT_1,
    runId: RUN_3,
    outcome: { variant: "failed", runId: RUN_3, cause: "recovery_exhausted" },
  });
  assert.ok(validateContract("urn:factory:context:RecordSummaryResult:1", failed).ok);
});

// Why: summary-run-bound mismatches and malformed summary requests must fail non-retryably with invalid_request.
test("context.recordSummary.v1 rejects mismatched outcome runId and malformed inputs non-retryably", async () => {
  await assert.rejects(
    () =>
      contextActivities["context.recordSummary.v1"]({
        projectId: PROJECT_1,
        runId: RUN_1,
        outcome: { variant: "completed", runId: RUN_OTHER, resultRef: "result-1" },
      }),
    (err: unknown) => isNonRetryableCode(err, "invalid_request"),
  );
  assert.throws(
    () =>
      recordSummary({
        projectId: PROJECT_1,
        runId: RUN_1,
        outcome: { variant: "completed", runId: RUN_OTHER, resultRef: "result-1" },
      }),
    (err: unknown) => isNonRetryableCode(err, "invalid_request"),
  );
  await assert.rejects(
    () =>
      Promise.resolve(
        Reflect.apply(contextActivities["context.recordSummary.v1"], undefined, [{ projectId: "proj-1" }]),
      ),
    (err: unknown) => isNonRetryableCode(err, "invalid_request"),
  );
});
