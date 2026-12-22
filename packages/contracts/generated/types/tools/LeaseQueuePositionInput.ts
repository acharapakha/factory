import type { Id } from "../common/Id.ts";

/**
 * Input to the lease_queue_position MCP tool: inspect the current queue or disposition state of a lease request by its requestId.
 */
export interface LeaseQueuePositionInput {
  requestId: Id;
}
