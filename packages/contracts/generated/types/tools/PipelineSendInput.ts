import type { Id } from "../common/Id.ts";
import type { InputRef } from "../common/InputRef.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * Stage a message for the current turn. The body tag matches the send kind (rule message-body-kind). Only an answer may go to a human. Both answer and ack require replyTo. The sender and the labels of its references come from the server.
 */
export interface PipelineSendInput {
  to:
    | {
        variant: "role";
        role: Id;
      }
    | {
        variant: "run";
        runId: RunId;
      }
    | {
        variant: "pipeline";
      }
    | {
        variant: "human";
      };
  kind: "answer" | "status_request" | "status" | "decision" | "handoff" | "blocker" | "finding" | "ack";
  body: {
    variant: "answer" | "status_request" | "status" | "decision" | "handoff" | "blocker" | "finding" | "ack";
    text: string;
  };
  replyTo?: Id;
  /**
   * @maxItems 32
   */
  refs?: InputRef[];
  requestHandle?: Id;
}
