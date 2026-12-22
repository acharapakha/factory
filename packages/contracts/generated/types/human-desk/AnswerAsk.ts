import type { Id } from "../common/Id.ts";

/**
 * Reply to one reviewed question using a pinned option or verbatim text.
 */
export interface AnswerAsk {
  askId: Id;
  replyTo: Id;
  choice:
    | {
        variant: "option";
        optionId: string;
      }
    | {
        variant: "text";
        text: string;
      };
}
