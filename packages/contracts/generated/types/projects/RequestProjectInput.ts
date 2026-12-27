import type { ProjectName } from "../projects/ProjectName.ts";
import type { ProjectRepository } from "../projects/ProjectRepository.ts";
import type { ProjectTeamName } from "../projects/ProjectTeamName.ts";

/**
 * Request a project from a GitHub repository and a Linear team. Reusing the client-generated requestId with the same content returns the same request. Reusing it with different content gives IDEMPOTENCY_CONFLICT.
 */
export interface RequestProjectInput {
  requestId: string;
  repository: ProjectRepository;
  linearTeam: ProjectTeamName;
  name?: ProjectName;
}
