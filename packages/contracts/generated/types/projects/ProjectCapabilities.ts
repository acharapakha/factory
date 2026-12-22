import type { VersionsResponse } from "../bootstrap/VersionsResponse.ts";
import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { ProjectName } from "../projects/ProjectName.ts";
import type { ProjectOperationId } from "../projects/ProjectOperationId.ts";

/**
 * Current capabilities for the authenticated caller in this project. The response confers no authority. Each use still requires live authorization and eligibility checks.
 */
export interface ProjectCapabilities {
  projectId: ProjectId;
  name: ProjectName;
  versions: VersionsResponse;
  /**
   * Published project-scoped HTTP operation IDs with a bound handler that are currently available to this caller.
   */
  operations: ProjectOperationId[];
  /**
   * One declaration per channel binding visible to this caller in this project.
   */
  channels: {
    bindingId: Id;
    connectorId: Id;
    buttons: boolean;
    threads: boolean;
    richContent: boolean;
    push: boolean;
    /**
     * The channel's declared maximum payload size in bytes.
     */
    maxBytes: number;
    /**
     * Current availability of this binding. An unknown or failed availability check is unavailable.
     */
    delivery: "available" | "unavailable";
  }[];
}
