import type { Id } from "../common/Id.ts";
import type { ProjectTeamName } from "../projects/ProjectTeamName.ts";

/**
 * Ask for other settings of a project at the revision in the command envelope. Name at least one. What is not named stays. Network hosts and passthrough can't be changed here. An accepted receipt says only that the factory has the request. What came of it is in the list of project requests, where requestId is this command's ID.
 */
export interface ChangeProjectCommand {
  /**
   * Teams of the project from now on, specified by ID. Send a listed team as returned. To include more teams by name, also supply linearTeams.
   *
   * @minItems 1
   */
  teams?: {
    id: Id;
    name?: ProjectTeamName;
  }[];
  /**
   * Teams of the project from now on, specified by name. When teams is also supplied, both lists make up the replacement.
   *
   * @minItems 1
   * @maxItems 20
   */
  linearTeams?: ProjectTeamName[];
  model?: Id;
  effort?: Id;
  /**
   * Replace the project's model pool. Null restores the project's earlier model settings.
   *
   * @minItems 1
   * @maxItems 32
   */
  modelSelection?:
    | {
        provider: Id;
        model: Id;
        effort: string;
      }[]
    | null;
  workType?: Id;
  /**
   * Replace the project environment with a JSON mapping (image, dockerfile or devcontainer plus optional instructions and commands with install, build and test). Send the JSON text null to remove it. Applies after the project restarts.
   */
  environment?: string;
}
