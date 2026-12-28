import type { WorkTypePackEntry } from "@acharapakha/factory-contracts";
import { delegationReviewStage } from "@acharapakha/factory-domain/work";
import type { Reads } from "@acharapakha/factory-platform-db";

type Runs = Awaited<ReturnType<Reads["traversalRuns"]>>;

/** Undefined keeps the original per-assignment rules. Only a completed writer on this selection binds the pass. */
export async function stageChange(
  read: Reads,
  itemId: string,
  traversalId: string,
  runs: Runs,
  workType: WorkTypePackEntry | undefined,
) {
  const final = await read.stageFinal(itemId, traversalId);
  let delegated = false;
  const replaced = new Set<string>();
  for (const { runId, phase } of runs) {
    if (phase !== "completed") continue;
    const request = await read.delegation(runId);
    if (!request) continue;
    if (request.replaced) {
      replaced.add(runId);
      continue;
    }
    if (!final || !request.decision) return null;
    if (request.decision.reason === "accepted") delegated = true;
  }
  if (!final) {
    if (!replaced.size) return undefined;
    // Shipping would otherwise count a revoked planner's commit alongside its successor's.
    const active = runs.filter((r) => !replaced.has(r.runId));
    const [writer, ...others] = active.filter((r) => r.phase === "completed" && r.headRevision);
    if (!writer || others.length || writer !== active.at(-1)) return null;
    if (runs.some((r) => r.assignmentId !== writer.assignmentId)) return null;
    const journalId = await read.runResult(writer.runId);
    return journalId ? { run: writer, reviewStage: undefined, journalId } : null;
  }
  const reviewStage = delegated ? delegationReviewStage(workType) : undefined;
  if (delegated && !reviewStage) return null;
  const run = runs.find((r) => r.runId === final.runId);
  if (
    run?.phase !== "completed" ||
    run.headRevision !== final.headRevision ||
    (await read.runResult(run.runId)) !== final.journalId
  )
    return null;
  return { run, reviewStage, journalId: final.journalId };
}
