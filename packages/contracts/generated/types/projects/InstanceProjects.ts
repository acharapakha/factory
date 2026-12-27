import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { InstanceProjectState } from "../projects/InstanceProjectState.ts";
import type { ProjectName } from "../projects/ProjectName.ts";
import type { ProjectRequestProblemCode } from "../projects/ProjectRequestProblemCode.ts";
import type { ProjectTeamMatch } from "../projects/ProjectTeamMatch.ts";

/**
 * Projects and requests to add projects on this instance.
 */
export interface InstanceProjects {
  acceptsProjects: boolean;
  /**
   * The reason additions are closed when acceptsProjects is false.
   */
  closedBecause?: "maintenance" | "restart_needed" | "launcher_gone";
  projects: {
    name: ProjectName;
    projectId?: ProjectId;
    /**
     * The client-generated request ID, visible only to the caller who submitted it.
     */
    requestId?: string;
    state: InstanceProjectState;
    since?: Instant;
    found?: {
      repository: string;
      account: string;
      baseBranch: string;
      team: ProjectTeamMatch;
      profile: Id;
      model: string;
      workType: "ticket_without_validation" | "ticket_with_review";
      allowedHosts: string[];
      /**
       * Protective path patterns from the source project that were omitted.
       */
      skippedPaths: string[];
    };
    problem?: {
      /**
       * Checking, or the setup step that failed.
       */
      step: string;
      code: ProjectRequestProblemCode;
      subject?: ProjectName;
      matches?: ProjectTeamMatch[];
    };
  }[];
}
