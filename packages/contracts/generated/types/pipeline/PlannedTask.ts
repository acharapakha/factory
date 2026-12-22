import type { AssignmentId } from "../common/AssignmentId.ts";
import type { Id } from "../common/Id.ts";

/**
 * The task binding in an item's stage plan. The producer selects the mode explicitly. Session verifies the assignment and mode before provisioning.
 */
export interface PlannedTask {
  taskId: AssignmentId;
  provider: string;
  profileId: Id;
  roleMode: "default" | "code" | "web";
}
