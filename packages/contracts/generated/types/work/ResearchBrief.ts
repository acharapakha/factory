import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * The host binds the agent's untrusted last message to its run and the source it read.
 */
export interface ResearchBrief {
  kind: "brief";
  projectId: ProjectId;
  itemId: ItemId;
  traversalId: Id;
  runId: RunId;
  sourceRevision: string;
  body: {
    summary: string;
    /**
     * @minItems 1
     * @maxItems 10
     */
    questions: string[];
    /**
     * @minItems 2
     * @maxItems 6
     */
    directions: string[];
  };
}
