import type { WorkTypePackEntry } from "@acharapakha/factory-contracts";
import type { Reads } from "@acharapakha/factory-platform-db";

type Runs = Awaited<ReturnType<Reads["traversalRuns"]>>;

/** Undefined keeps the original per-assignment rules. A published request without a final can never use them. */
export async function stageChange(
  read: Reads,
  itemId: string,
  traversalId: string,
  runs: Runs,
  workType: WorkTypePackEntry | undefined,
) {
  const final = await read.stageFinal(itemId, traversalId);
  let delegated = false;
  for (const { runId } of runs) {
    const request = await read.delegation(runId);
    if (!request) continue;
    if (!final || !request.decision) return null;
    if (request.decision.reason === "accepted") delegated = true;
  }
  if (!final) return undefined;
  if (delegated) {
    const review = workType?.stageBindings.find((stage) => stage.stageId === "review");
    const next = workType?.definition.edges.find(
      (edge) => edge.from === "implement" && edge.onOutcome === "passed",
    )?.to;
    if (review?.primaryRole !== "validator" || next?.variant !== "stage" || next.stageId !== review.stageId)
      return null;
  }
  const run = runs.find((r) => r.runId === final.runId);
  if (
    run?.phase !== "completed" ||
    run.headRevision !== final.headRevision ||
    (await read.runResult(run.runId)) !== final.journalId
  )
    return null;
  return { run, delegated, journalId: final.journalId };
}
