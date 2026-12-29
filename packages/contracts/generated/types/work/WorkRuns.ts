import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * The programs and models saved for one item's runs across all its traversals.
 */
export interface WorkRuns {
  projectId: ProjectId;
  itemId: ItemId;
  runs: {
    runId: RunId;
    program: Id;
    /**
     * The model recorded at launch, or unknown if missing.
     */
    model: string;
    part: "worked" | "reviewed";
  }[];
}
