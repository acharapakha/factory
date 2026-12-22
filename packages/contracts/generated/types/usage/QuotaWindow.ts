import type { Instant } from "../common/Instant.ts";

/**
 * One quota window of a provider account. remaining can be unknown (absent); limitReached is always stated, so an observed limit survives a missing remaining.
 */
export interface QuotaWindow {
  /**
   * The provider-defined interval, such as 5h or 7d.
   */
  kind: string;
  remaining?: number;
  unit: "percent" | "tokens" | "requests" | "unknown";
  resetsAt?: Instant;
  limitReached: boolean;
}
