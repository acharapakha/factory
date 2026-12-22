import type { Id } from "../common/Id.ts";

/**
 * Input to the lease_list MCP tool: list project-scoped leases with optional resource, kind, state and pagination filters.
 */
export interface LeaseListInput {
  resourceId?: Id;
  kind?: string;
  state?: "held_by_run" | "held_for_verification" | "release_pending" | "resetting" | "available" | "quarantined";
  limit?: number;
  cursor?: string;
}
