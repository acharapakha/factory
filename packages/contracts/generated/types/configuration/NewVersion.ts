import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";

export interface NewVersion {
  state: "current" | "available" | "waiting" | "due" | "updating" | "updated" | "failed";
  running: string;
  available?: string;
  /**
   * @maxItems 5
   */
  changes?: string[];
  choice?: "now" | "once-idle";
  waitingFor: {
    projectId: ProjectId;
    itemId: ItemId;
    ticket: string;
  }[];
  staysOpen: {
    projectId: ProjectId;
    itemId: ItemId;
    ticket: string;
    why: string;
  }[];
  sentence: string;
}
