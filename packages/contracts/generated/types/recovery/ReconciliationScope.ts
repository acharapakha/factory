import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * The input of recovery.checkDivergence.v1: one reconciliation pass over a project, or over one item of it.
 */
export interface ReconciliationScope {
  projectId: ProjectId;
  itemId?: ItemId;
}
