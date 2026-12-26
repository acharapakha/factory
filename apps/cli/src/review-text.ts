import type { createClient } from "@acharapakha/factory-contracts/sdk";
import { quoted } from "./change-text.ts";

export type Review = Awaited<ReturnType<ReturnType<typeof createClient>["getWorkReview"]>>;

type Known = Exclude<Review["review"], { readonly variant: "none" }>;
/** Where the item is now, and the commit that its open or last given approval is for. */
export interface Now {
  readonly stageId: string | undefined;
  readonly asked: string | undefined;
}

/**
 * Why a review says nothing about the present commit. Undefined when it is about that one, or nobody was asked about
 * another. The server gives an answer only once the item has left the review, so one next to that stage is an older one.
 */
function outdated({ variant, headRevision }: Known, { stageId, asked }: Now): string | undefined {
  if (variant === "running") return undefined;
  if (stageId === "implement" || (stageId === "review" && variant === "answered"))
    return "The change was sent back after this review. No second agent has read the new work.";
  return asked === undefined || asked === headRevision
    ? undefined
    : `The approval is for commit ${asked}. No second agent has read that one.`;
}

/** What a second agent said about the finished change. Nothing for a server from before this read. */
export function reviewLines({ review }: Partial<Review>, now: Now): string[] {
  if (review === undefined || review.variant === "none") return [];
  const older = outdated(review, now);
  const lines = said(review, older === undefined ? "" : ", of an earlier commit");
  return older === undefined ? lines : [...lines, `  ${older}`];
}

function said(review: Known, of: string): string[] {
  const about = `(run ${review.runId}, commit ${review.headRevision})`;
  const line = (text: string) => `Review by a second agent${of}: ${text} ${about}`;
  switch (review.variant) {
    case "running":
      return [line("Under way")];
    case "unanswered":
      return [line("No valid answer")];
    case "answered": {
      const known: Readonly<Record<string, string>> = {
        approve: "No objection",
        ask_owner: "It asks you to look at the change",
      };
      return [
        `${line(known[review.answer] ?? review.answer)}. It read the change and was told not to run tests. It decides nothing. In its own words:`,
        `  ${quoted(review.summary)}`,
        ...review.reasons.map(
          ({ code, text, paths }) =>
            `  ${code}: ${quoted(text)}${paths.length ? ` in ${paths.map(quoted).join(", ")}` : ""}`,
        ),
        ...review.lookedAt.map((text) => `  Looked at: ${quoted(text)}`),
      ];
    }
  }
}
