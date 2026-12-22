/**
 * The derived standing of a recorded non-fact ledger entry after folding its birth basis and later follow-ups.
 */
export type EntryStanding =
  | "unverified"
  | "reported"
  | "verified"
  | "user_confirmed"
  | "pending"
  | "accepted"
  | "rejected"
  | "refuted"
  | "superseded";
