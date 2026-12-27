import type { Fence } from "../common/Fence.ts";
import type { Instant } from "../common/Instant.ts";
import type { LogicalTurn } from "../common/LogicalTurn.ts";
import type { QuotaQuery } from "../usage/QuotaQuery.ts";

/**
 * One confirmed refusal or committed success for a turn attempt. Report the same observation time on redelivery. Only a limit can name a reset. A success clears elapsed retries without reporting a balance.
 */
export interface QuotaTurn {
  account: QuotaQuery;
  logicalTurn: LogicalTurn;
  fence: Fence;
  observedAt: Instant;
  outcome: "limit" | "outage" | "success";
  resetsAt?: Instant;
}
