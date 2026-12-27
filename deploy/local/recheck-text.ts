import type { answerFoundPush, FoundPush, PushAnswer } from "../../packages/features/broker/src/activities/index.ts";

type Outcome = Awaited<ReturnType<typeof answerFoundPush>>;

const REFUSED: Partial<Record<Outcome, string>> = {
  already_answered: "This push was answered before, with another answer. The first answer stays.",
  nothing_to_answer: "No found push of this operation waits for an answer.",
  changed: "The branch no longer shows what your answer is about. Look at it again before you answer.",
  not_approved:
    "This commit can't be accepted, because it isn't the approved one, its approval no longer stands or a rule refused it.",
  unreadable: "The branch could not be read. Try again later.",
};

interface Seen {
  /** Whether a step or the operation moved on. */
  changed: boolean;
  /** Whether anything was stored, even only what GitHub showed. */
  recorded: boolean;
  found: FoundPush | null;
  answer?: PushAnswer | undefined;
}

function firstLine(outcome: Outcome, { changed, recorded, answer }: Seen) {
  const did = recorded ? "Recorded what the check found." : "Only looked.";
  if (outcome === "settled") return changed ? "Settled." : `${did} The operation was settled before.`;
  if (answer && REFUSED[outcome]) return `Your answer was not stored. ${REFUSED[outcome]}`;
  return `${answer ? "Your answer is stored." : did} The operation is not settled yet.`;
}

/** What a recheck says. Its first line tells whether anything was settled. */
export function recheckText([projectId, operationId]: readonly [string, string], outcome: Outcome, seen: Seen): string {
  const { found } = seen;
  const lines = [firstLine(outcome, seen)];
  if (!found) return lines.join("\n");
  const { repository, branch, commit, planned, acceptable } = found;
  const command = (word: PushAnswer["answer"]) =>
    `  node deploy/local/factory.ts project recheck ${projectId} ${operationId} ${word} ${commit}`;
  lines.push(
    "",
    "A push was seen on the ticket's branch and waits for your answer:",
    `  Repository: ${repository}`,
    `  Branch:     ${branch}`,
    `  Found:      ${commit}`,
    `  Planned:    ${planned}`,
    "",
    ...(acceptable
      ? ["To record it as this ticket's push:", command("accept")]
      : [
          "It can't be accepted, because it isn't the approved commit, its approval no longer stands or a rule refused it.",
        ]),
    "To record that you dealt with it yourself:",
    command("by-hand"),
    "",
    "Either way the ticket keeps its status, and the factory opens no pull request for it. Nothing changes on the code host.",
    "An answer is final. Until then the project can't be archived.",
  );
  return lines.join("\n");
}
