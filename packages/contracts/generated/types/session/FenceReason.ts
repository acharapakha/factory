/**
 * Why a run is fenced from outside: its release was revoked, it was contained, or its binding was removed with stop_now.
 */
export type FenceReason = "revoked" | "contained" | "binding_removed";
