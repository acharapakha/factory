import type { Fence } from "../common/Fence.ts";
import type { Instant } from "../common/Instant.ts";
import type { LogicalTurn } from "../common/LogicalTurn.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * Scan at turn start under the current fence or periodically repair a project. For dead_run, verify the run's lifecycle in the named project and return only its pending delivery IDs for redirect. No live reservation is needed.
 */
export type MailboxScanRequest =
  | {
      variant: "turn_start";
      logicalTurn: LogicalTurn;
      fence: Fence;
    }
  | {
      variant: "dead_run";
      projectId: ProjectId;
      runId: RunId;
    }
  | {
      variant: "repair";
      projectId: ProjectId;
      asOf: Instant;
    };
