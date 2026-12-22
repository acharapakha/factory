import type { Id } from "../common/Id.ts";

/**
 * Input to the lease_renew MCP tool: extend a held lease fenced by its leaseGeneration and receipted by heartbeatId.
 */
export interface LeaseRenewInput {
  leaseId: Id;
  leaseGeneration: number;
  heartbeatId: Id;
  extendTtlMs?: number;
}
