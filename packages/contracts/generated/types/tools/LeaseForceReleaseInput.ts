import type { Id } from "../common/Id.ts";

/**
 * Input to the human-only lease_force_release MCP tool: move a quarantined lease into resetting with a fresh generation and verified reset.
 */
export interface LeaseForceReleaseInput {
  leaseId: Id;
  leaseGeneration: number;
  reason: string;
}
