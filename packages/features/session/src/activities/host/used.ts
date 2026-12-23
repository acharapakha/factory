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
  for (const { inputTokens, cachedTokens = 0, outputTokens } of reports) {
    if (inputTokens === undefined || outputTokens === undefined || cachedTokens > inputTokens) return undefined;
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
