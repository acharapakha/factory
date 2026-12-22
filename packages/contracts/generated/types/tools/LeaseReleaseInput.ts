import type { Id } from "../common/Id.ts";

/**
 * Input to the lease_release MCP tool: release a held lease at its current leaseGeneration, revoking holder access and scheduling a control-side reset.
 */
export interface LeaseReleaseInput {
  leaseId: Id;
  leaseGeneration: number;
  reason?: string;
}
