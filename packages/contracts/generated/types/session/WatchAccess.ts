import type { AttemptId } from "../common/AttemptId.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * Current availability for the identified viewer and attempt. This answer grants no access to later reads.
 */
export interface WatchAccess {
  projectId: ProjectId;
  runId: RunId;
  viewerId: string;
  state: "opening" | "opened" | "closed";
  attemptId: AttemptId;
  generation: number;
  available: boolean;
}
