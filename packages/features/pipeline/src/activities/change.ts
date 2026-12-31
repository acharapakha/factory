import type { ChangeSummary, StageAssessment, WorkTypePackEntry } from "@acharapakha/factory-contracts";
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

/** Legacy ticket commands have no place and remain evidence. What the factory itself chose to run stops a round. */
export function failedChangeCheck(checks: ChangeSummary["checks"]) {
  return checks?.find(
    ({ command, end, place }) =>
      (place || command === "pnpm run check:changed") && end.variant === "exited" && end.exitCode !== 0,
  );
}

/** Only the initial second writer can keep its start. The host records dirty files and failed checks on its result. */
export async function keptStageRun(read: Reads, itemId: string, traversalId: string, runs: Runs) {
  const run = runs.at(-1);
  if (run?.phase !== "completed" || run.headRevision !== null) return;
  if (runs.some((other) => other.assignmentId !== run.assignmentId || (other !== run && other.phase === "completed")))
    return;
  if ((await read.stageFinal(itemId, traversalId)) || (await read.delegation(run.runId))) return;
  const start = await read.runStart(run.runId);
  if (!start?.adoptable) return;
  const journal = await read.runResult(run.runId);
  if (!journal) return;
  const turn = await read.committedTurn(run.runId, journal);
  if (turn?.turnOutcome !== "result" || turn.resultRef !== journal) return;
  const failed = turn.failureObservations.some(({ failureClass }) => failureClass === "change_checks_failed");
  if (turn.failureObservations.length && !failed) return;
  return { run, start, failed };
}

export async function assessChangeCheck(
  read: Pick<Reads, "changeSummary">,
  itemId: string,
  requestId: string,
  runs: readonly Pick<Runs[number], "phase" | "headRevision">[],
): Promise<Extract<StageAssessment, { variant: "finding" }> | undefined> {
  for (const { phase, headRevision } of runs) {
    if (phase !== "completed" || !headRevision) continue;
    const summary = await read.changeSummary(itemId, headRevision);
    if (failedChangeCheck(summary?.checks))
      return { variant: "finding", findingId: requestId, kind: "local_fix", reasonRef: "change_checks_failed" };
  }
  return undefined;
}
