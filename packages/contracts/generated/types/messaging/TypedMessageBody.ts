import type { Id } from "../common/Id.ts";
import type { RedirectDisposition } from "../messaging/RedirectDisposition.ts";

/**
 * The body of a message, tagged with its kind; the tag equals the message's kind (rule message-body-kind in src/rules.ts). Supporting, searched and output references travel as the message's artifactRefs, never inside the body. A steer names the revision it was written against, so a stale relay is flagged before posting, and the steer it supersedes; both are kept. Only a confirmed steer is posted. Only the fields the design names are here; the channel parts add the rest as new versions.
 */
export type TypedMessageBody =
  | {
      variant: "question";
      text: string;
      /**
       * The choices offered; empty for an open question.
       *
       * @maxItems 64
       */
      options: string[];
      /**
       * The default a human escalation proposes.
       */
      proposedDefault?: string;
    }
  | {
      variant: "answer";
      text: string;
    }
  | {
      variant: "status_request";
      text: string;
    }
  | {
      variant: "status";
      text: string;
    }
  | {
      variant: "decision";
      text: string;
    }
  | {
      variant: "handoff";
      text: string;
    }
  | {
      variant: "blocker";
      text: string;
    }
  | {
      variant: "check_in";
      text: string;
    }
  | {
      variant: "finding";
      text: string;
    }
  | {
      variant: "ack";
      text: string;
    }
  | {
      variant: "steer";
      text: string;
      baseRevision: Id;
      confirmed: true;
      supersedes?: Id;
    }
  | {
      variant: "human_step_report";
      outcome: "done" | "failed" | "unsure";
      text: string;
    }
  | {
      variant: "no_answer";
      askId: Id;
    }
  | {
      variant: "redirect_notice";
      deliveryId: Id;
      disposition: RedirectDisposition;
    };
