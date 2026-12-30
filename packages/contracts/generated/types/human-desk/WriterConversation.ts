import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * The posted thread in sequence order, with at most 64 KiB of text including options. The current writer, revision for steering and last reviewed sequence come from the same snapshot. Received means that the writer committed the turn with the owner's input. A received remark's runId names the run that received it. A pending remark waits for the item's next writer. An answer's runId names the run that asked. A question's id is both askId and replyTo. Option IDs are o1, o2 and so on in the order shown. Quote the writer's words, including option labels, as untrusted text.
 */
export interface WriterConversation {
  itemId: ItemId;
  pipelineId: Id;
  runId?: RunId;
  revision: Id;
  reviewedThrough: number;
  /**
   * @maxItems 32
   */
  entries: (
    | {
        variant: "remark";
        id: Id;
        runId: RunId;
        sequence: number;
        text: string;
        state: "pending" | "received" | "cancelled";
      }
    | {
        variant: "question";
        id: Id;
        runId: RunId;
        sequence: number;
        text: string;
        /**
         * @minItems 2
         * @maxItems 6
         */
        options: string[];
        revision: Id;
        openedAt: Instant;
        waitUntil: Instant;
        state: "open" | "answered" | "cancelled";
        answerId?: Id;
      }
    | {
        variant: "answer";
        id: Id;
        runId: RunId;
        sequence: number;
        askId: Id;
        optionId: string;
        state: "pending" | "received" | "cancelled";
      }
  )[];
}
