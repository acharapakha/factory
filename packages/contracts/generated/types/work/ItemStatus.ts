/**
 * State of the item machine, or unknown when the reader has no reliable state.
 */
export type ItemStatus =
  | "received"
  | "triaging"
  | "ready"
  | "awaiting_type"
  | "running"
  | "paused"
  | "parked_migration"
  | "parked_runtime"
  | "stopping"
  | "delivered"
  | "failed"
  | "closed"
  | "cancelled"
  | "unknown"
  | (string & {});
