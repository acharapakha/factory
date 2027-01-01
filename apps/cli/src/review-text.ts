import type { createClient } from "@acharapakha/factory-contracts/sdk";
import { quoted } from "@acharapakha/factory-contracts/words";

export type Review = Awaited<ReturnType<ReturnType<typeof createClient>["getWorkReview"]>>;

export type ReviewHistory = Awaited<ReturnType<ReturnType<typeof createClient>["getWorkReviewHistory"]>>;

/** What a second agent said about the finished change. Nothing for a server from before this read. */
export function reviewLines({ review }: Partial<Review>, reason?: string): string[] {
  return review && review.variant !== "none" ? runLines(review, reason) : [];
}

export function reviewHistoryLines(history: ReviewHistory, latest: Partial<Review>, reason?: string): string[] {
  const review = latest.review;
  return history.reviews.flatMap((run) =>
    runLines(run, review?.variant === "unanswered" && review.runId === run.runId ? reason : undefined, true),
  );
}

function runLines(
  review: Exclude<Review["review"], { variant: "none" }> | ReviewHistory["reviews"][number],
  reason?: string,
  historical = false,
): string[] {
  const about = `(run ${review.runId}, commit ${review.headRevision})`;
  const line = (text: string) => `Review by a second agent: ${text} ${about}`;
  switch (review.variant) {
    case "running":
      return [line("Under way")];
    case "unanswered":
      return [line(reason ?? (historical ? "No valid answer" : "No valid answer for the present change"))];
    case "withheld":
      return [line("Answer withheld")];
    case "answered": {
      const known: Readonly<Record<string, string>> = {
        approve: "No objection",
        ask_owner: "It asks you to look at the change",
      };
      const later = historical ? "" : " Later work, if any, was not reviewed.";
      return [
        `${line(known[review.answer] ?? review.answer)}. It read this commit and was told not to run tests.${later} In its own words:`,
        `  ${quoted(review.summary)}`,
        ...review.reasons.map((finding) => {
          const { code, text, paths } = finding;
          const where = paths.length ? ` in ${paths.map(quoted).join(", ")}` : "";
          const settled = "settledBy" in finding ? ` (Settled in run ${finding.settledBy})` : "";
          return `  ${code}: ${quoted(text)}${where}${settled}`;
        }),
        ...review.lookedAt.map((text) => `  Looked at: ${quoted(text)}`),
      ];
    }
  }
}
