import type { Causation } from "../common/Causation.ts";
import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Input to remediation.tombstone.v1: record a cited tombstone over a quarantined record.
 */
export interface TombstoneRequest {
  projectId: ProjectId;
  targetRef: Id;
  citationRef: Id;
  causation: Causation;
}
