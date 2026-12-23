import type { PublishedChange } from "./published.ts";

export interface PullRequestText {
  readonly title: string;
  readonly body: string;
}

const MADE = "This change was made by the factory and approved by its owner.";
const NO_SUBJECT = "Change without a commit message";
const CUT = "The messages are longer than this. The commits have all of them.";
/** GitHub takes 256 characters. The connector can still escape some of these, which makes them longer. */
const MAX_TITLE = 100;
/** GitHub takes 65,536 characters, and the owner's card has to show the text besides everything else. */
const MAX_MESSAGES = 10_000;

/** The first `limit` characters, never half of one. A character is at most two units long. */
const startOf = (text: string, limit: number) => [...text.slice(0, 2 * limit)].slice(0, limit).join("");

/** Without invisible signs, and without the start of a hidden comment: by such a one the connector finds its own work. */
const plain = (message: string) =>
  message
    .replace(/\r\n?/g, "\n")
    .replace(/[^\P{Cc}\n\t]|[\p{Cf}\u2028\u2029]/gu, " ")
    .replaceAll("<!--", "<! --")
    .trim();

/**
 * The title and text of the pull request, from nothing but the commits that the approval covers. An agent wrote their
 * messages, so they stand in a code block: there the host shows them as they are, and notifies and links nobody.
 *
 * The first commit that has a subject gives the title. It makes the change, and the later ones mostly correct it.
 */
export function pullRequestText(commits: PublishedChange["commits"]): PullRequestText {
  const messages = commits.map(({ message }) => plain(message)).filter(Boolean);
  const subject = messages[0]?.split("\n", 1)[0]?.replaceAll("\t", " ").trim() ?? NO_SUBJECT;
  const title = startOf(subject, MAX_TITLE) === subject ? subject : `${startOf(subject, MAX_TITLE - 1)}\u2026`;
  const all = messages.join("\n\n---\n\n");
  if (!all) return { title, body: MADE };
  const shown = startOf(all, MAX_MESSAGES);
  // A block ends only at a fence that is at least as long as its first one.
  const longest = Math.max(2, ...(shown.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(longest + 1);
  return { title, body: [`${fence}\n${shown}\n${fence}`, ...(shown === all ? [] : [CUT]), MADE].join("\n\n") };
}
