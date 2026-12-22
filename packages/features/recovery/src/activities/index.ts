import type { ImplementedActivity, IngestionDisposition, IngestRequest } from "@acharapakha/factory-contracts";
import { implementActivity, registerActivities } from "@acharapakha/factory-contracts";
import { activities } from "@acharapakha/factory-contracts/temporal";

export function ingestJournal(input: IngestRequest): IngestionDisposition {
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
