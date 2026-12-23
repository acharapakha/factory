import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Why an item ended, or until when it waits for CI. Both are absent while neither applies. endReason is a code such as ci_failed. Show an unknown code as it is. The item ends at ciWaitUntil unless CI finished before.
 */
export interface WorkReason {
  projectId: ProjectId;
  itemId: ItemId;
  endReason?: Id;
  ciWaitUntil?: Instant;
}
