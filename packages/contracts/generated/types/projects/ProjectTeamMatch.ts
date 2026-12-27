import type { ProjectTeamName } from "../projects/ProjectTeamName.ts";

/**
 * A Linear team identified by its key and name.
 */
export interface ProjectTeamMatch {
  key: string;
  name: ProjectTeamName;
}
