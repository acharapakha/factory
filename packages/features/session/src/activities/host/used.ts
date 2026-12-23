import type { TurnExecution } from "@acharapakha/factory-contracts";
import type { TurnUsed } from "../../questions.ts";

interface Reported {
  /** All input, also what came from the cache. */
  readonly inputTokens?: number;
  readonly cachedTokens?: number;
  readonly outputTokens?: number;
}

/**
 * What an attempt at a turn used: its run's ID and numbers, and nothing else. `undefined` when the program left a
 * number out, because a missing one must not be counted as zero.
 */
export function turnUsed(
  { logicalTurn, fence }: Pick<TurnExecution, "logicalTurn" | "fence">,
  reports: readonly Reported[],
): TurnUsed | undefined {
  let [newInputTokens, cachedInputTokens, output] = [0, 0, 0];
  for (const { inputTokens, cachedTokens, outputTokens } of reports) {
    if (inputTokens === undefined || cachedTokens === undefined || outputTokens === undefined) return undefined;
    if (cachedTokens > inputTokens) return undefined;
    newInputTokens += inputTokens - cachedTokens;
    cachedInputTokens += cachedTokens;
    output += outputTokens;
  }
  if (reports.length === 0) return undefined;
  const { runId, generation } = fence;
  return {
    runId,
    generation,
    turn: logicalTurn.logicalTurnSeq,
    newInputTokens,
    cachedInputTokens,
    outputTokens: output,
  };
}

/**
 * Keeps and sends what a finished turn used, and returns at once: finished work neither waits for its numbers nor fails
 * for them. What has not arrived when the process stops is lost, and the item then says that a turn is not counted.
 */
export function usageRecorder<T extends Reported>(options: {
  readonly keep: (journalId: string, usage: readonly T[]) => Promise<void>;
  readonly send: (used: TurnUsed) => Promise<unknown>;
  readonly report: (line: string) => void;
}) {
  const { keep, send, report } = options;
  return (execution: Pick<TurnExecution, "logicalTurn" | "fence">, usage: readonly T[], journalId: string): void => {
    const failed = (what: string) => () =>
      report(`The tokens of a turn of run ${execution.fence.runId} could not be ${what}`);
    void keep(journalId, usage).catch(failed("written to this machine's disk"));
    const used = turnUsed(execution, usage);
    if (used) void send(used).catch(failed("stored"));
  };
}
