/**
 * Only a granted claimant may start work. A waiting claimant can ask again.
 */
export type StageTurnResult = "granted" | "waiting";
