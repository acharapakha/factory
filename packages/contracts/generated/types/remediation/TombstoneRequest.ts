import type { Causation } from "../common/Causation.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Input to remediation.tombstone.v1: tombstone one quarantined ledger entry under its own T3 approval.
 */
export interface TombstoneRequest {
  projectId: ProjectId;
  detectionId: string;
  entryId: string;
  approvalId: string;
  reasonCode: string;
  causation: Causation;
}
