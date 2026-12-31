import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { Labels } from "../common/Labels.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { WorkProgress } from "../work/WorkProgress.ts";
import type { WorkReason } from "../work/WorkReason.ts";
import type { WorkStatus } from "../work/WorkStatus.ts";

/**
 * The first page starts with items open for admission, followed by ended items. Later pages contain ended items. Both groups are newest start first. All rows of a page come from the same moment. next is there when older ended items follow. The Factory-Work-List-Open-Count response header counts the leading open rows and appends a slash and the total open count when open rows are omitted.
 */
export interface WorkList {
  projectId: ProjectId;
  /**
   * @maxItems 100
   *
   * Items: One item, as its status, reason and progress reads tell it.
   */
  items: {
    /**
     * The ticket as it was read at the start. Its labels apply to the title, too. title is absent for an item that was started before titles were kept.
     */
    ticket: {
      key: Id;
      title?: string;
      labels: Labels;
    };
    startedAt: Instant;
    status: WorkStatus;
    reason: WorkReason;
    progress: WorkProgress;
  }[];
  next?: string;
}
