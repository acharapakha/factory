/**
 * Sums over reports only. Pending attempts, missing attempts and older turns with gaps are separate counts outside reports. Unpriced attempts have reported tokens but no price.
 */
export interface SpendSubtotal {
  /**
   * Total input and output as an integer string, or null without reports.
   */
  tokens: string | null;
  /**
   * USD list price of priced reports rounded together to cents, or null without priced reports.
   */
  pricedUsd: string | null;
  /**
   * Label the priced subtotal "at most" when a higher rate may have been used.
   */
  atMost: boolean;
  reports: number;
  unpricedAttempts: number;
  receiptDatedReports: number;
  pendingAttempts: number;
  missingAttempts: number;
  legacyTurnsWithoutReports: number;
}
