import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * The owner's remarks in order. Only a run named here may receive a new remark. Received means that the writer committed the turn with the remark in its input. A received entry's runId names the run that received it. A pending one waits for the item's next writer.
 */
export interface WriterTalk {
  itemId: ItemId;
  revision: Id;
  runId?: RunId;
  /**
   * @maxItems 32
   */
  entries: {
    id: Id;
    runId: RunId;
    text: string;
    state: "pending" | "received" | "cancelled";
  }[];
}
