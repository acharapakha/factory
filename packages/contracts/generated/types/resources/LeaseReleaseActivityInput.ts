import type { AssignmentId } from "../common/AssignmentId.ts";
import type { Id } from "../common/Id.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * Input to lease.release.v1: release or transfer leases held by a run, assignment, leaseId or verification reference, executing access revocation and control-side reset when released.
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
