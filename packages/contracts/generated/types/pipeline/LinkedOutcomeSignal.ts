import type { ProjectId } from "../common/ProjectId.ts";
import type { LinkedOutcome } from "../work/LinkedOutcome.ts";

/**
 * The pipeline dispatcher sends a committed outcome to each waiting item in the project. Match the active link and deduplicate by source and outcomeRef. A missing disposition means unresolved.
 */
export interface LinkedOutcomeSignal {
  projectId: ProjectId;
  outcome: LinkedOutcome;
}
