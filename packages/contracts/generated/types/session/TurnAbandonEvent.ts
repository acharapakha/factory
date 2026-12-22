/**
 * What ends a reserved turn without a commit.
 */
export type TurnAbandonEvent = "nothing_presented" | "fresh_rehydration" | "failover_fresh_session" | "stop_or_cancel";
