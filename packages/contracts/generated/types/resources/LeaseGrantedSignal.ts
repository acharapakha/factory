import type { AssignmentId } from "../common/AssignmentId.ts";
import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * Payload of pipeline.leaseGranted.v1: notifies WorkItemWorkflow that a queued lease request has been promoted and granted.
 */
export interface LeaseGrantedSignal {
  requestId: Id;
  assignmentId: AssignmentId;
  runId: RunId;
  leaseId: Id;
  leaseGeneration: number;
  /**
   * @minItems 1
   */
  resourceIds: Id[];
  expiresAt: Instant;
}
