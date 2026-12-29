import { describe, expect, it } from "bun:test";
import { ActivityContractError, validateProjectId, validateRunId } from "@acharapakha/factory-contracts";
import { contextActivities } from "@acharapakha/factory-features/context/activities";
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
const RUN_OTHER = runId("run-other");

function isNonRetryableCode(error: unknown, code: string): boolean {
  if (error instanceof ActivityContractError) return error.code === code && error.nonRetryable === true;
  if (error instanceof ApplicationFailure) return error.type === code && error.nonRetryable === true;
  return false;
}

describe("activities", () => {
  // Why: summary-run-bound mismatches and malformed summary requests must fail non-retryably with invalid_request.
  it("context.recordSummary.v1 rejects mismatched outcome runId and malformed inputs non-retryably", async () => {
    const call = contextActivities({ context: { projectId: PROJECT_1 }, build: "worker" })["context.recordSummary.v1"];
    await expect(
      (() =>
        call({
          projectId: PROJECT_1,
          runId: RUN_1,
          outcome: { variant: "completed", runId: RUN_OTHER, resultRef: "result-1" },
        }))(),
    ).rejects.toThrow(expect.toSatisfy((err: unknown) => isNonRetryableCode(err, "invalid_request")));
    await expect((() => Promise.resolve(Reflect.apply(call, undefined, [{ projectId: "proj-1" }])))()).rejects.toThrow(
      expect.toSatisfy((err: unknown) => isNonRetryableCode(err, "invalid_request")),
    );
  });
});
