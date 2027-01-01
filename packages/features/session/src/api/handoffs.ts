import type { HandoffList, HandoffRecord, HandoffSearch } from "@acharapakha/factory-contracts";
import { formatUsd, type ModelPrice, priceAttempt, sumUsage } from "@acharapakha/factory-domain/usage";
import { type ProjectContext, type Reads, readsAsOwner, readTogether } from "@acharapakha/factory-platform-db";

type Found = NonNullable<Awaited<ReturnType<Reads["handoffs"]>>>;

/** What the factory knows itself. Cost and duration come from the same records as the cost report. */
function factsOf(
  { record, runState, measured, summary }: Found["rows"][number],
  { runs, attempts }: Pick<Found, "runs" | "attempts">,
  models: readonly ModelPrice[],
): HandoffRecord["facts"] {
  // A short question within a run has its own time. What it cost is not recorded.
  if (record.role === "question") return measured;
  const run = runs.find(({ runId }) => runId === record.runId);
  const durationMs = run?.startedAt && run.endedAt ? Date.parse(run.endedAt) - Date.parse(run.startedAt) : undefined;
  const usage = sumUsage(
    attempts.filter(({ runId }) => runId === record.runId).map((attempt) => priceAttempt(attempt, models)),
  );
  return {
    ...(runState && { runState }),
    ...(summary && {
      change: {
        baseRevision: summary.baseRevision,
        headRevision: summary.headRevision,
        commits: summary.commitCount,
        changedFiles: summary.files.length,
        files: summary.files.slice(0, 50).map(({ path }) => path),
        checks: (summary.checks ?? []).map(({ command, end }) => ({ command, end })),
      },
    }),
    ...(durationMs !== undefined && durationMs >= 0 && { durationMs }),
    ...(!usage.unpricedAttempts && { pricedUsd: formatUsd(usage.pricedUsd) }),
  };
}

/** The owner's view of the handoffs. Text of an agent that had read something sensitive is left out. */
export async function findHandoffs(
  context: ProjectContext,
  search: HandoffSearch,
  models: readonly ModelPrice[],
): Promise<HandoffList | undefined> {
  if (!readsAsOwner(context)) return undefined;
  const found = await readTogether(context, (read) => read.handoffs(search));
  if (!found) return undefined;
  const handoffs = found.rows.map((row): HandoffRecord => {
    const { claims, ...record } = row.record;
    return {
      ...record,
      ...(claims && (row.labels?.sensitive === false ? { claims } : { withheld: true as const })),
      facts: factsOf(row, found, models),
    };
  });
  const last = handoffs.at(-1);
  return { projectId: context.projectId, handoffs, ...(found.more && last && { next: last.handoffId }) };
}
