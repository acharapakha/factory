import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { HandoffRecord } from "../session/HandoffRecord.ts";

/**
 * The handoffs that fit the question, the newest first. Ask with next for the page after.
 */
export interface HandoffList {
  projectId: ProjectId;
  /**
   * @maxItems 50
   */
  handoffs: HandoffRecord[];
  next?: Id;
}
