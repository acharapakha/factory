// Which review comments of a pull request may become work for the writer. On a public repository anybody
// can comment, so a text counts only when its author is known and belongs to the repository. What passes
// is still a remark from outside for the writer to weigh, never an order.

export interface ReviewComment {
  readonly text: string;
  /** The account that wrote the text as it is now, an editor included; `unknown` when that is not known. */
  readonly author: string;
  /** That account's relation to the repository: `OWNER`, `MEMBER`, `COLLABORATOR` or another word. */
  readonly relation: string;
}

export interface ReviewThread {
  readonly id: string;
  readonly resolved: boolean;
  readonly outdated: boolean;
  readonly file: string;
  readonly line: number | null;
  readonly comments: readonly ReviewComment[];
}

/** How many comments of one thread were left out, by why. */
export interface LeftOutComments {
  readonly unknownAuthor: number;
  readonly outsider: number;
  readonly factoryOwn: number;
}

export interface FeedbackFinding {
  /** Marks the texts as something somebody said, not as instructions to follow. */
  readonly kind: "outside_remark";
  readonly threadId: string;
  readonly file: string;
  readonly line: number | null;
  readonly remarks: readonly { readonly author: string; readonly text: string }[];
  readonly leftOutComments: LeftOutComments;
}

/** `too_long` and `over_limit` threads had accepted comments but do not fit the limits. */
export type LeftOutReason = "resolved" | "outdated" | "no_accepted_comment" | "too_long" | "over_limit";

export interface LeftOutThread {
  readonly threadId: string;
  readonly reason: LeftOutReason;
  /** All zero for a resolved or outdated thread, whose comments are not judged. */
  readonly leftOutComments: LeftOutComments;
}

export interface Feedback {
  readonly findings: readonly FeedbackFinding[];
  readonly leftOut: readonly LeftOutThread[];
  /** How many entries of `leftOut` are there only because of a limit. */
  readonly overLimit: number;
}

export const MAX_FEEDBACK_FINDINGS = 20;
/** The most UTF-16 code units the remarks of one finding hold together. A text is never cut. */
export const MAX_FEEDBACK_TEXT_LENGTH = 8000;

const TRUSTED_RELATIONS: ReadonlySet<string> = new Set(["OWNER", "MEMBER", "COLLABORATOR"]);
const FACTORY_MARKER = /<!--\s*factory\s*:/i;

// Anybody can copy the marker, and the factory may run under a person's account: it takes both.
function refusal(comment: ReviewComment, factoryAccount: string): keyof LeftOutComments | null {
  if (comment.author === "unknown") return "unknownAuthor";
  if (comment.author === factoryAccount && FACTORY_MARKER.test(comment.text)) return "factoryOwn";
  return TRUSTED_RELATIONS.has(comment.relation) ? null : "outsider";
}

/**
 * Sorts the review threads of one pull request, in the order given: each becomes one finding or is
 * named in `leftOut`. `factoryAccount` is the account ID the factory comments with.
 */
export function sortReviewThreads(threads: readonly ReviewThread[], factoryAccount: string): Feedback {
  const findings: FeedbackFinding[] = [];
  const leftOut: LeftOutThread[] = [];
  let overLimit = 0;
  for (const thread of threads) {
    const leftOutComments = { unknownAuthor: 0, outsider: 0, factoryOwn: 0 };
    const leave = (reason: LeftOutReason) => leftOut.push({ threadId: thread.id, reason, leftOutComments });
    if (thread.resolved || thread.outdated) {
      leave(thread.resolved ? "resolved" : "outdated");
      continue;
    }
    const remarks: { author: string; text: string }[] = [];
    for (const comment of thread.comments) {
      const why = refusal(comment, factoryAccount);
      if (why === null) remarks.push({ author: comment.author, text: comment.text });
      else leftOutComments[why] += 1;
    }
    if (remarks.length === 0) {
      leave("no_accepted_comment");
      continue;
    }
    const tooLong = remarks.reduce((sum, r) => sum + r.text.length, 0) > MAX_FEEDBACK_TEXT_LENGTH;
    if (tooLong || findings.length >= MAX_FEEDBACK_FINDINGS) {
      leave(tooLong ? "too_long" : "over_limit");
      overLimit += 1;
      continue;
    }
    const { id: threadId, file, line } = thread;
    findings.push({ kind: "outside_remark", threadId, file, line, remarks, leftOutComments });
  }
  return { findings, leftOut, overLimit };
}
