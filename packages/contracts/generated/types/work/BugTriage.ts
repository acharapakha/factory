import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * The host binds the agent's untrusted last message to its run and the source it read.
 */
export interface BugTriage {
  kind: "triage";
  projectId: ProjectId;
  itemId: ItemId;
  traversalId: Id;
  runId: RunId;
  sourceRevision: string;
  body: {
    verdict: "bug" | "duplicate" | "feature_request" | "insufficient_information" | "non_bug" | "systemic_cause";
    severity: "low" | "medium" | "high" | "critical";
    finding: string;
  };
}
