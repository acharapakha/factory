import type { VersionsResponse } from "../bootstrap/VersionsResponse.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { NonProjectOperationId } from "../projects/NonProjectOperationId.ts";

/**
 * Authenticated discovery before project selection. This response describes the caller's current choices and confers no authority. Project access is checked again when a choice is used.
 */
export interface Capabilities {
  versions: VersionsResponse;
  /**
   * Only projects the caller can currently see and select. An empty list exposes no other projects.
   */
  authorizedChoices: ProjectId[];
  /**
   * Published non-project HTTP operation IDs with a bound handler that are currently available to this caller.
   */
  operations: NonProjectOperationId[];
}
