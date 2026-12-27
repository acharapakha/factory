import type { Id } from "../common/Id.ts";
import type { ProjectTeamName } from "../projects/ProjectTeamName.ts";

/**
 * Ask for other settings of a project at the revision in the command envelope. Name at least one. What is not named stays. Network hosts and passthrough can't be changed here. An accepted receipt says only that the factory has the request. What came of it is in the list of project requests, where requestId is this command's ID.
 */
export interface ChangeProjectCommand {
  /**
   * All Linear teams of the project from now on.
   *
   * @minItems 1
   * @maxItems 20
   */
  linearTeams?: ProjectTeamName[];
  model?: Id;
  effort?: Id;
  workType?: Id;
}
