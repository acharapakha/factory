/**
 * The state of an item before or after a recorded transition.
 */
export type ItemState =
  | "received"
  | "triaging"
  | "ready"
  | "awaiting_type"
  | "running"
  | "paused"
  | "parked_migration"
  | "parked_runtime"
  | "delivered"
  | "failed"
  | "closed"
  | "cancelled";
