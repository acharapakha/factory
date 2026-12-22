import type { AssignmentId } from "../common/AssignmentId.ts";
import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";
import type { StageRuntime } from "../releases/StageRuntime.ts";

/**
 * The input that starts the child workflow session.RunWorkflow.v1 for one run of an assignment: its place in the item, its provider binding and its stage runtime. A successor run names its predecessor and why it follows it.
 */
export interface RunStart {
  projectId: ProjectId;
  itemId: ItemId;
  traversalId: Id;
  assignmentId: AssignmentId;
  runId: RunId;
  provider: string;
  profileId: Id;
  stageRuntime: StageRuntime;
  predecessor?: {
    runId: RunId;
    reason: "redirect" | "failover" | "revoke" | "resume";
  };
}
