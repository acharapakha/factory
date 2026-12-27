import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Ask the machine named by the settings snapshot about its checked profiles before requesting a slot.
 */
export interface WorkerStatusRequest {
  projectId: ProjectId;
  hostId: Id;
}
