import type { createClient } from "@acharapakha/factory-contracts/sdk";
import { quoted } from "@acharapakha/factory-contracts/words";

export type Review = Awaited<ReturnType<ReturnType<typeof createClient>["getWorkReview"]>>;

/** What a second agent said about the finished change. Nothing for a server from before this read. */
export function reviewLines({ review }: Partial<Review>, reason?: string): string[] {
  if (review === undefined || review.variant === "none") return [];
  const about = `(run ${review.runId}, commit ${review.headRevision})`;
  const line = (text: string) => `Review by a second agent: ${text} ${about}`;
  switch (review.variant) {
    case "running":
      return [line("Under way")];
    case "unanswered":
      return [line(reason ?? "No valid answer for the present change")];
    case "answered": {
      const known: Readonly<Record<string, string>> = {
        approve: "No objection",
        ask_owner: "It asks you to look at the change",
      };
      return [
        `${line(known[review.answer] ?? review.answer)}. It read this commit and was told not to run tests. Later work, if any, was not reviewed. It decides nothing. In its own words:`,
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
