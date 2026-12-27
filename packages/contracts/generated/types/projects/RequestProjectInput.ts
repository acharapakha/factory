import type { ProjectName } from "../projects/ProjectName.ts";

/**
 * Request a project from a GitHub repository and a Linear team. Reusing the client-generated requestId with the same content returns the same request. Reusing it with different content gives IDEMPOTENCY_CONFLICT.
 */
export interface RequestProjectInput {
  requestId: string;
  repository: string;
  linearTeam: string;
  name?: ProjectName;
}
