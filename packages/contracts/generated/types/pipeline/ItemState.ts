/**
 * The state of an item before or after a recorded transition. A cancelled item is stopping until its runs and what it sent are over. It then ends as cancelled, or as what became of its merge.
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
  | "stopping"
  | "delivered"
  | "failed"
  | "closed"
  | "cancelled";
