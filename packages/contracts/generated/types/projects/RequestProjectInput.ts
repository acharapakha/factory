import type { Id } from "../common/Id.ts";
import type { ProjectName } from "../projects/ProjectName.ts";
import type { ProjectNetworkHosts } from "../projects/ProjectNetworkHosts.ts";
import type { ProjectRepository } from "../projects/ProjectRepository.ts";
import type { ProjectTeamName } from "../projects/ProjectTeamName.ts";

/**
 * Request a project from a GitHub repository and a ticket source. Reusing the client-generated requestId with the same content returns the same request. Reusing it with different content gives IDEMPOTENCY_CONFLICT.
 */
export interface RequestProjectInput {
  requestId: string;
  repository: ProjectRepository;
  linearTeam: ProjectTeamName;
  name?: ProjectName;
  allowedHosts?: ProjectNetworkHosts;
  /**
   * Installed providers to use for all roles. Omit to use the project's default models.
   *
   * @minItems 1
   * @maxItems 20
   */
  providers?: Id[];
}
