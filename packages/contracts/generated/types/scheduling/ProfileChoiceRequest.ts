import type { AssignmentId } from "../common/AssignmentId.ts";
import type { Fence } from "../common/Fence.ts";
import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Verify the live fence and selection revision. Scheduling reads the assignment role, binding chain, eligible profiles, accounts, current quotas, capabilities, independence constraints, policy and clock before choosing.
 */
export interface ProfileChoiceRequest {
  projectId: ProjectId;
  itemId: ItemId;
  traversalId: Id;
  assignmentId: AssignmentId;
  fence: Fence;
  runtimeManifestRef: Id;
  selectionRevision: number;
}
