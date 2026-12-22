import type { AssignmentId } from "../common/AssignmentId.ts";
import type { Id } from "../common/Id.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * Input to lease.release.v1: release or transfer leases for a reason-specific target (runId/assignmentId for run_enters_wait, runId for holder_fenced and run_ended, leaseId with leaseGeneration for holder_released, verificationRef for verification_done, assignmentId for task_cancelled). Any targeted release carries leaseId and leaseGeneration together; stageDeclaresHold is required and may be true only for run_enters_wait with runId, assignmentId and verificationRef. Executes access revocation and control-side reset when released.
 */
export interface LeaseReleaseActivityInput {
  runId?: RunId;
  assignmentId?: AssignmentId;
  leaseId?: Id;
  leaseGeneration?: number;
  verificationRef?: Id;
  reason:
    | "run_enters_wait"
    | "holder_fenced"
    | "run_ended"
    | "verification_done"
    | "holder_released"
    | "task_cancelled";
  stageDeclaresHold: boolean;
  holdMaxMs?: number;
}
