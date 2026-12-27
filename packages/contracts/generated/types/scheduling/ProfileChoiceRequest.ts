import type { AssignmentId } from "../common/AssignmentId.ts";
import type { Fence } from "../common/Fence.ts";
import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { WorkerStatus } from "../session/WorkerStatus.ts";

/**
 * Verify the live fence and selection revision. Scheduling reads the assignment role, binding chain, eligible profiles, accounts, current quotas, capabilities, independence constraints, policy and clock before choosing. A caller that can run only one profile names it with provider and profileId. The choice is then exactly that profile, or the call fails. A role request supplies the worker status from the snapshot machine. Older callers may omit both selectors.
 */
export interface ProfileChoiceRequest {
  projectId: ProjectId;
  itemId: ItemId;
  traversalId: Id;
  assignmentId: AssignmentId;
  fence: Fence;
  runtimeManifestRef: Id;
  selectionRevision: number;
  role?: string;
  provider?: string;
  profileId?: Id;
  workerStatus?: WorkerStatus;
}
