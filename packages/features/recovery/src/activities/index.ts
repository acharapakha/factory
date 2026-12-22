import type { ImplementedActivity, IngestionDisposition, IngestRequest } from "@acharapakha/factory-contracts";
import { implementActivity, registerActivities, validateContract } from "@acharapakha/factory-contracts";
import { activities } from "@acharapakha/factory-contracts/temporal";
import { ApplicationFailure } from "@temporalio/activity";

function invalidRequest(message: string): never {
  throw Object.assign(ApplicationFailure.nonRetryable(message, "invalid_request"), {
    code: "invalid_request" as const,
  });
}

export function ingestJournal(input: IngestRequest): IngestionDisposition {
  if (!validateContract("urn:factory:recovery:IngestRequest:1", input).ok) {
    invalidRequest("Invalid journal ingest request");
  }
  return {
    projectId: input.projectId,
    ...(input.runId === undefined ? {} : { runId: input.runId }),
    status: "complete",
    entries: [],
  };
}

export const ingestJournalActivity: ImplementedActivity<"recovery.ingestJournal.v1"> = implementActivity(
  activities["recovery.ingestJournal.v1"],
  async (input) => ingestJournal(input),
);

export const recoveryActivities = registerActivities([ingestJournalActivity]);
