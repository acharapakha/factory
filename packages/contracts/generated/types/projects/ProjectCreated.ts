import type { Instant } from "../common/Instant.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Result of projects.create.v1: the allocated project ID and creation timestamp.
 */
export interface ProjectCreated {
  projectId: ProjectId;
  createdAt: Instant;
}
