import type { Causation } from "../common/Causation.ts";
import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Input to remediation.quarantine.v1: quarantine a referenced artifact or record so reads withhold it.
 */
export interface QuarantineRequest {
  projectId: ProjectId;
  targetRef: Id;
  reason: string;
  causation: Causation;
}
