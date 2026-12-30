import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * Local actions for the verified owner. Copy attachCommand as plain text only while present.
 */
export interface RunActions {
  projectId: ProjectId;
  runId: RunId;
  canOpen: boolean;
  attachCommand?: string;
}
