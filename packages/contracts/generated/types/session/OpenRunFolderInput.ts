import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * Open one run of the item on this machine. Omit runId to select the working agent or latest remaining folder.
 */
export interface OpenRunFolderInput {
  requestId: string;
  targetProjectId: ProjectId;
  itemId: ItemId;
  runId?: RunId;
  editor?: string;
}
