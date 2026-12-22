import type { Causation } from "../common/Causation.ts";
import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Input to remediation.rebuildDerived.v1: rebuild derived summaries and indexes after quarantine or redaction.
 */
export interface RebuildDerivedRequest {
  projectId: ProjectId;
  scopeRef: Id;
  causation: Causation;
}
