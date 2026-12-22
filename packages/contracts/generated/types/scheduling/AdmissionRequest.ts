import type { AssignmentId } from "../common/AssignmentId.ts";
import type { Fence } from "../common/Fence.ts";
import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";
import type { QuotaState } from "../usage/QuotaState.ts";

/**
 * The input of scheduling.admit.v1: admit a run to a slot under its fence, for a provider profile, with the quota state the run obtained just before.
 */
export interface AdmissionRequest {
  projectId: ProjectId;
  runId: RunId;
  assignmentId: AssignmentId;
  fence: Fence;
  profileId: Id;
  quotaState: QuotaState;
}
