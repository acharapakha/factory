import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * The host binds a plan's decided direction from the ticket or architecture to its run and the source it read.
 */
export interface PlanDirection {
  kind: "direction";
  projectId: ProjectId;
  itemId: ItemId;
  traversalId: Id;
  runId: RunId;
  sourceRevision: string;
  body: {
    summary: string;
    direction: string;
    reason: string;
  };
}
