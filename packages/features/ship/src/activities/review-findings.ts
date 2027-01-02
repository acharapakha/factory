import { type ChangeSummary, type ReviewAnswer, validateReviewAnswer } from "@acharapakha/factory-contracts";

export const MAX_REVIEW_FINDING_BYTES = 16_384;

type Reason = ReviewAnswer["reasons"][number];

// Any other code, also one that is added later, stays with whoever approves.
const CORRECTABLE: ReadonlySet<Reason["code"]> = new Set([
  "not_the_ticket",
  "outside_ticket",
  "risky_behaviour",
  "weaker_test",
  "unsure",
]);

export function commitMessageInstruction({ code, place, paths }: Pick<Reason, "code" | "place" | "paths">): boolean {
  return code === "instructions_in_data" && place === "commit_message" && paths.length === 0;
}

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
    !answer.reasons.every((reason) => CORRECTABLE.has(reason.code) || commitMessageInstruction(reason))
  )
    return null;
  const { summary, reasons } = answer;
  const cut = (kept: number) =>
    JSON.stringify({
      summary,
      reasons: reasons
        .slice(0, kept)
        .map(({ code, text, paths, place }) => ({ code, text, paths, ...(place !== undefined && { place }) })),
      omittedReasons: reasons.length - kept,
    });
  // The longest summary that the contract allows fits without any reason.
  let kept = reasons.length;
  while (kept > 0 && Buffer.byteLength(cut(kept)) > maxBytes) kept--;
  return cut(kept);
}
