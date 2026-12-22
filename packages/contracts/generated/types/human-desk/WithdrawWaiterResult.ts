/**
 * The withdrawn assignment ends as cancelled. With waiters remaining the step stays open. With no waiters, reserve the step for item cancellation under the lock so a new request opens another step. Only recordStep commits closure. Replay the original answer on retry.
 */
export interface WithdrawWaiterResult {
  variant: "waiters_remain" | "no_waiters";
  endedAs: "cancelled";
}
