import type { ImplementedActivity, RecordSummaryRequest, RecordSummaryResult } from "@acharapakha/factory-contracts";
import { implementActivity, registerActivities } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { activities } from "@acharapakha/factory-contracts/temporal";

export function recordSummary(input: RecordSummaryRequest): RecordSummaryResult {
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
