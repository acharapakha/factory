import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { EnvironmentBuildStatus } from "../projects/EnvironmentBuildStatus.ts";
import type { InstanceProjectState } from "../projects/InstanceProjectState.ts";
import type { ProjectName } from "../projects/ProjectName.ts";
import type { ProjectNetworkHosts } from "../projects/ProjectNetworkHosts.ts";
import type { ProjectRepository } from "../projects/ProjectRepository.ts";
import type { ProjectRequestProblemCode } from "../projects/ProjectRequestProblemCode.ts";
import type { ProjectTeamMatch } from "../projects/ProjectTeamMatch.ts";
import type { ProjectTeamName } from "../projects/ProjectTeamName.ts";
import type { GitBranchName } from "../tools/GitBranchName.ts";

/**
 * Projects of this instance, with the requests to add or change one.
 */
export interface InstanceProjects {
  acceptsProjects: boolean;
  /**
   * The reason additions are closed when acceptsProjects is false.
   */
  closedBecause?: "maintenance" | "restart_needed" | "launcher_gone" | (string & {});
  /**
   * Items: A project, or a request. projectId names the project that the row stands for. changeOf names the project that a request wants to change. It is there exactly when the row's state is that of such a request, under way or refused. On the project's own row it equals projectId. A refused change is a row of its own, without projectId. A row with changeOf has neither repository nor linearTeam. A request to add a project has both.
   */
  projects: {
    name: ProjectName;
    projectId?: ProjectId;
    revision?: Id;
    /**
     * The client-generated ID of the latest request, visible only to the caller who submitted it. For a change it is the ID of the command.
     */
    requestId?: string;
    changeOf?: ProjectId;
    repository?: ProjectRepository;
    linearTeam?: ProjectTeamName;
    state: InstanceProjectState;
    since?: Instant;
    /**
     * The project has a validated model change awaiting the end of open tickets.
     */
    modelPoolWaiting?: boolean;
    /**
     * Model and effort pairs for this project, with availability at discovery time. Only the verified owner gets this field.
     */
    modelChoices?: {
      /**
       * Why a legacy model or effort has no effect.
       */
      legacyNotice?: string;
      models: {
        id: Id;
        name: string;
        provider: Id;
        /**
         * @minItems 1
         */
        efforts: Id[];
        waitingEffort?: Id;
        selectedEffort?: Id;
        /**
         * A discovery issue for a model in the project's current pool.
         */
        discoveryNotice?: string;
        /**
         * Why this model is outside the project's current pool.
         */
        ineligible?: string;
        /**
         * Why this model cannot be selected.
         */
        unavailable?: string;
      }[];
      providerProblems: {
        provider: Id;
        reason: string;
      }[];
      checkedAt?: Instant;
    };
    /**
     * Why the programs of a project that is down ended, and whether the factory starts them again. It can quote a program's output, so show it as untrusted plain text. Only the owner's own login gets it.
     */
    downReason?: string;
    found?: {
      repository: ProjectRepository;
      account: string;
      baseBranch: GitBranchName;
      team: ProjectTeamMatch;
      profile: Id;
      model: Id;
      effort: Id;
      workType: Id;
      /**
       * @maxItems 0
       */
      allowedHosts: string[];
      approvedHosts?: ProjectNetworkHosts;
      packageHosts?: ProjectNetworkHosts;
      /**
       * Why a draft left out the source project's denial of agent questions.
       */
      questionNotice?: string;
      /**
       * Protective path patterns from the source project that were omitted.
       */
      skippedPaths: string[];
    };
    problem?: {
      /**
       * Checking, or the setup step where the problem occurred.
       */
      step:
        | "checking"
        | "temporal_route"
        | "nats_account"
        | "storage_root"
        | "knowledge_index"
        | "repository_copy"
        | "ticket_tracker"
        | "settings"
        | "runtime_release"
        | "capacity"
        | "access"
        | (string & {});
      code: ProjectRequestProblemCode;
      subject?: ProjectName;
      /**
       * The tracker's key of the open ticket, such as DOC-12. Never its title.
       */
      ticket?: string;
      missingHosts?: ProjectNetworkHosts;
      /**
       * Kinds of work for which a model selection leaves no candidate.
       *
       * @minItems 1
       * @maxItems 32
       */
      missingRoles?: Id[];
      matches?: ProjectTeamMatch[];
    };
    /**
     * Outbound internet policy from the project file. Only logins that can read the project's settings receive it, and it is omitted when the file cannot be read.
     */
    network?: {
      internet: "open" | "listed" | (string & {});
      allowedHosts?: string[];
    };
    /**
     * The installed project settings and any different values in its file for the next successful setup. Only the owner's own login gets them.
     */
    settings?: {
      allowedTeamIds: {
        current: {
          /**
           * @minItems 1
           */
          value: Id[];
          source: "file" | "change" | (string & {});
        };
        /**
         * Team IDs from the project file when they differ from the installed IDs.
         *
         * @minItems 1
         */
        next?: Id[];
      };
      /**
       * The installed and pending teams in the form accepted by ChangeProject.
       */
      teams?: {
        /**
         * @minItems 1
         */
        current: {
          id: Id;
          name?: ProjectTeamName;
        }[];
        /**
         * @minItems 1
         */
        next?: {
          id: Id;
          name?: ProjectTeamName;
        }[];
        /**
         * Why one or more teams are shown by ID alone.
         */
        notice?: string;
      };
      workType: {
        current: {
          value: Id;
          source: "file" | "change" | (string & {});
        };
        next?: Id;
      };
    };
    /**
     * The owner's environment as JSON text, null when unset. Absent when unavailable.
     */
    environment?: string;
    /**
     * Where the agents of new tickets work: in the sandbox, or directly on this computer. The owner's last confirmed choice holds over the project file; `file` is present only when the file says otherwise. Only the owner's own login gets it.
     */
    place?: {
      current: "sandbox" | "machine" | (string & {});
      source: "file" | "owner" | (string & {});
      file?: "sandbox" | "machine" | (string & {});
      /**
       * With the owner's choice of this computer, the folders that commands may read besides the fixed list.
       */
      readable?: string[];
      /**
       * With the owner's choice of this computer, the project's commands there.
       */
      commands?: {
        install?: string;
        build?: string;
        test?: string;
      };
    };
    environmentBuild?: EnvironmentBuildStatus;
    /**
     * A file on the target branch that the owner can select explicitly.
     */
    proposedDevcontainer?: ".devcontainer/devcontainer.json" | ".devcontainer.json" | (string & {});
  }[];
}
