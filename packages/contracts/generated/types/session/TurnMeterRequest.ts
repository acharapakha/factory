import type { Fence } from "../common/Fence.ts";
import type { LogicalTurn } from "../common/LogicalTurn.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { Ref } from "../common/Ref.ts";

/**
 * Check the effective settings for one invocation of a reserved turn.
 */
export interface TurnMeterRequest {
  projectId: ProjectId;
  logicalTurn: LogicalTurn;
  fence: Fence;
  snapshotRef: Ref;
}
