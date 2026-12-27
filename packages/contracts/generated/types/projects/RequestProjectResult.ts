import type { Instant } from "../common/Instant.ts";
import type { InstanceProjectState } from "../projects/InstanceProjectState.ts";
import type { ProjectName } from "../projects/ProjectName.ts";

/**
 * The status of the accepted request, also visible on the instance project list.
 */
export interface RequestProjectResult {
  requestId: string;
  name: ProjectName;
  state: InstanceProjectState;
  since: Instant;
}
