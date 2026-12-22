import type { ItemId } from "../common/ItemId.ts";
import type { RunId } from "../common/RunId.ts";
import type { StreamSnapshot } from "../events/StreamSnapshot.ts";
import type { DeskEntry } from "../human-desk/DeskEntry.ts";

/**
 * One item or run thread in chronological order, including its target even on an empty page.
 */
export interface ConversationPage {
  itemId: ItemId;
  runId?: RunId;
  snapshot: StreamSnapshot;
  /**
   * @maxItems 100
   */
  entries: DeskEntry[];
  next?: string;
}
