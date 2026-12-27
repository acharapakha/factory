import type { answerFoundPush, FoundPush, PushAnswer } from "../../packages/features/broker/src/activities/index.ts";

type Outcome = Awaited<ReturnType<typeof answerFoundPush>>;

const REFUSED: Partial<Record<Outcome, string>> = {
  already_answered: "This push was answered before, with another answer. The first answer stays.",
  nothing_to_answer: "No found push of this operation waits for an answer.",
  changed: "The branch no longer shows what your answer is about. Look at it again before you answer.",
  not_approved: "This commit can't be accepted, because it isn't the approved one or its approval was taken back.",
  unreadable: "The branch could not be read. Try again later.",
};

function firstLine(outcome: Outcome, changed: boolean, answer: PushAnswer | undefined) {
  if (outcome === "settled") return changed ? "Settled." : "Only looked. The operation was settled before.";
  if (answer && REFUSED[outcome]) return `Your answer was not stored. ${REFUSED[outcome]}`;
  const rest = "The operation is not settled yet.";
  if (answer && changed) return `Your answer is stored. ${rest}`;
  return changed ? `Recorded what the check found. ${rest}` : `Only looked. ${rest}`;
}

/** What a recheck says. Its first line tells whether anything was settled. */
export function recheckText(
  [projectId, operationId]: readonly [string, string],
  outcome: Outcome,
  { changed, found, answer }: { changed: boolean; found: FoundPush | null; answer?: PushAnswer | undefined },
): string {
  const lines = [firstLine(outcome, changed, answer)];
  if (!found) return lines.join("\n");
  const { repository, branch, commit, planned, acceptable } = found;
  const command = (word: PushAnswer["answer"]) =>
    `  node deploy/local/factory.ts project recheck ${projectId} ${operationId} ${word} ${commit}`;
  lines.push(
    "",
    "A push is on the code host after the factory had given it up:",
    `  Repository: ${repository}`,
    `  Branch:     ${branch}`,
    `  Found:      ${commit}`,
    `  Planned:    ${planned}`,
    "",
    ...(acceptable
      ? ["To record it as this ticket's push:", command("accept")]
      : ["It can't be accepted, because it isn't the approved commit or its approval was taken back."]),
    "To record that you dealt with it yourself:",
    command("by-hand"),
    "",
    "Either way the ticket keeps its status, and the factory opens no pull request for it. Nothing changes on the code host.",
    "An answer is final. Until then the project can't be archived.",
  );
  return lines.join("\n");
}
