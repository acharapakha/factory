/**
 * Item state, taken_over after an owner takeover, or unknown.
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
  | "taken_over"
  | "unknown"
  | (string & {});
