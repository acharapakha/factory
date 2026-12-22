import type { Instant } from "../common/Instant.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * Result of remediation.rebuildDerived.v1: restricted to derived_rebuilt or closed, the only remediation step that may conclude an incident.
 */
export interface RebuildDerivedDisposition {
  remediationId: string;
  state: "derived_rebuilt" | "closed";
  completedAt: Instant;
  affectedRunIds: RunId[];
  /**
   * @maxItems 0
   */
  remaining: string[];
  rotation?: "verified";
}
