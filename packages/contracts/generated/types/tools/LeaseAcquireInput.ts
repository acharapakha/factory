import type { Id } from "../common/Id.ts";

/**
 * Input to the lease_acquire MCP tool: request exclusive or pooled project resources under a project-unique requestId. Run identity, project and attempt fence come from the gateway session.
 */
export interface LeaseAcquireInput {
  requestId: Id;
  /**
   * @minItems 1
   */
  resourceIds: Id[];
  priority?: number;
  ttlMs?: number;
  waitMode: "wait" | "no_wait";
}
