import type { Fence } from "../common/Fence.ts";
import type { LogicalTurn } from "../common/LogicalTurn.ts";

/**
 * The stored spending decision for this turn and attempt.
 */
export interface TurnMeterResult {
  logicalTurn: LogicalTurn;
  fence: Fence;
  decision: "allow" | "spend_limit" | "spend_unknown";
}
