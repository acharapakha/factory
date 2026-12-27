import { implementActivity, type RunOutcome, registerActivities } from "@acharapakha/factory-contracts";
import {
  type ProjectContext,
  type RunMetadata,
  recordRunOutline,
  StorageError,
} from "@acharapakha/factory-platform-db";
import { ApplicationFailure } from "@temporalio/activity";

const names = { lead: "Writer", validator: "Reviewer", researcher: "Researcher" };

// A result reference names a journal. Neither the journal nor the reviewer's verdict belongs in the outline.
function outline(outcome: RunOutcome, run: RunMetadata | undefined) {
  const who = run?.role ? names[run.role] : "Run";
  const turns = run?.turns ?? 0;
  const parts = [`${who} ${outcome.variant} in ${turns} ${turns === 1 ? "turn" : "turns"}.`];
  if ("cause" in outcome) parts.push(`Reason: ${outcome.cause}.`);
  if (run?.reviewedHead) parts.push(`Head under review: ${run.reviewedHead}.`);
  else if (run?.commit) parts.push(`Last recorded commit: ${run.commit}.`);
  return parts.join(" ");
}

export function contextActivities({ context, build }: { context: ProjectContext; build: string }) {
  return registerActivities([
    implementActivity("context.recordSummary.v1", async (input) => {
      try {
        return await recordRunOutline(context, input, build, outline);
      } catch (error) {
        if (error instanceof StorageError && error.final)
          throw ApplicationFailure.nonRetryable(error.message, error.code);
        throw error;
      }
    }),
  ]);
}
