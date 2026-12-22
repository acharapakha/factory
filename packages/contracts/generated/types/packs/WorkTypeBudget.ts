/**
 * Token and time limits with whole percentage thresholds that may exceed 100.
 */
export interface WorkTypeBudget {
  softTokenBudget: number;
  warnPercent: number[];
  maxDurationMs: number;
}
