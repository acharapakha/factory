import type { ImplementedActivity, RecordSummaryRequest, RecordSummaryResult } from "@acharapakha/factory-contracts";
import { implementActivity, registerActivities, validateContract } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { activities } from "@acharapakha/factory-contracts/temporal";
import { ApplicationFailure } from "@temporalio/activity";

function invalidRequest(message: string): never {
  throw Object.assign(ApplicationFailure.nonRetryable(message, "invalid_request"), {
    code: "invalid_request" as const,
  });
}

export function recordSummary(input: RecordSummaryRequest): RecordSummaryResult {
  if (!validateContract("urn:factory:context:RecordSummaryRequest:1", input).ok) {
    invalidRequest("Invalid record summary request");
  }
  const summaryId =
    input.outcome.variant === "completed"
      ? input.outcome.resultRef
      : `summary-${digest([input.projectId, input.runId, input.outcome.variant]).slice(7, 39)}`;
  return { summaryId };
}

export const recordSummaryActivity: ImplementedActivity<"context.recordSummary.v1"> = implementActivity(
  activities["context.recordSummary.v1"],
  async (input) => recordSummary(input),
);

export const contextActivities = registerActivities([recordSummaryActivity]);
