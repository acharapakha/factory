import { type ChangeSummary, type ReviewAnswer, validateReviewAnswer } from "@acharapakha/factory-contracts";

export const MAX_REVIEW_FINDING_BYTES = 16_384;

// Any other code, also one that is added later, stays with whoever approves.
const CORRECTABLE: ReadonlySet<ReviewAnswer["reasons"][number]["code"]> = new Set([
  "not_the_ticket",
  "outside_ticket",
  "risky_behaviour",
  "weaker_test",
  "unsure",
]);

/**
 * The finding for the writer, or null when the objection is not the writer's to correct. It is JSON text, because
 * the reviewer read outside data: its words stay quoted values. By default the recorded finding keeps the first reasons that fit.
 */
export function reviewFinding(
  answer: unknown,
  { headRevision, diffDigest }: Pick<ChangeSummary, "headRevision" | "diffDigest">,
  maxBytes = MAX_REVIEW_FINDING_BYTES,
): string | null {
  if (
    !validateReviewAnswer(answer) ||
    answer.answer !== "ask_owner" ||
    answer.headRevision !== headRevision ||
    answer.diffDigest !== diffDigest ||
    !answer.reasons.length ||
    !answer.reasons.every(({ code }) => CORRECTABLE.has(code))
  )
    return null;
  const { summary, reasons } = answer;
  const cut = (kept: number) =>
    JSON.stringify({
      summary,
      reasons: reasons.slice(0, kept).map(({ code, text, paths }) => ({ code, text, paths })),
      omittedReasons: reasons.length - kept,
    });
  // The longest summary that the contract allows fits without any reason.
  let kept = reasons.length;
  while (kept > 0 && Buffer.byteLength(cut(kept)) > maxBytes) kept--;
  return cut(kept);
}
