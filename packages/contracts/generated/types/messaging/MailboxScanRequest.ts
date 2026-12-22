import type { Fence } from "../common/Fence.ts";
import type { Instant } from "../common/Instant.ts";
import type { LogicalTurn } from "../common/LogicalTurn.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * The input of messaging.scanMailbox.v1: a scan at a turn start, under the current fence, or the periodic mailbox repair of a project.
 */
export type MailboxScanRequest =
  | {
      variant: "turn_start";
      logicalTurn: LogicalTurn;
      fence: Fence;
    }
  | {
      variant: "repair";
      projectId: ProjectId;
      asOf: Instant;
    };
