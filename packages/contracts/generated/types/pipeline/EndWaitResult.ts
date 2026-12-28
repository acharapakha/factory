import type { StageTurnResult } from "../pipeline/StageTurnResult.ts";

/**
 * A grant restores the ticket's place. The delivery must still claim its turn.
 */
export interface EndWaitResult {
  status: StageTurnResult;
}
