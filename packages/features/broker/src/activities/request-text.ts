import type { PublishedChange } from "./published.ts";

export interface PullRequestText {
  readonly title: string;
  readonly body: string;
}

/** Written before anybody decides, so it names no approver. */
const MADE = "This change was made by the factory and approved there. Its records name who approved it.";
const NO_SUBJECT = "Change without a commit message";
const CUT = "The messages are longer than this. The commits have all of them.";
/** How many characters are taken, and how long they may get. GitHub takes 256 characters. */
const TITLE = { characters: 100, room: 256 };
/** GitHub takes 65,536 characters, and the owner's card has to show the text in as many, besides everything else. */
const MESSAGES = { characters: 10_000, room: 20_000 };

/** The most that a character can become: `&` is escaped to five, and the card's quotes make no other one longer. */
const grown = (sign: string) => (/[!-/:-@[-`{-~]/.test(sign) ? 5 : sign === "\n" ? 2 : sign.length);
/** Each backtick can also make both fences longer. */
const inBlock = (sign: string) => (sign === "`" ? 3 : 1) * grown(sign);

/** The start of a text that keeps both limits, never with half a character at its end. */
function startOf(text: string, { characters, room }: typeof TITLE, cost: (sign: string) => number) {
  let end = 0;
  let count = 0;
  let length = 0;
  for (const sign of text) {
    count += 1;
    length += cost(sign);
    if (count > characters || length > room) break;
    end += sign.length;
  }
  return text.slice(0, end);
}
function titleOf(subject: string) {
  if (startOf(subject, TITLE, grown) === subject) return subject;
  return `${startOf(subject, { characters: TITLE.characters - 1, room: TITLE.room - 1 }, grown)}\u2026`;
}

/** Without invisible or broken signs, and without the start of a hidden comment: by such a one the connector finds its own work. */
const plain = (message: string) =>
  message
    .replace(/\r\n?/g, "\n")
    .replace(/[^\P{Cc}\n\t]|[\p{Cf}\p{Cs}\p{Default_Ignorable_Code_Point}\u2028\u2029\u2800]/gu, " ")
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
  const title = titleOf(subject);
  const all = messages.join("\n\n---\n\n");
  if (!all) return { title, body: MADE };
  const shown = startOf(all, MESSAGES, inBlock);
  // A block ends only at a fence that is at least as long as its first one.
  const longest = Math.max(2, ...(shown.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(longest + 1);
  return { title, body: [`${fence}\n${shown}\n${fence}`, ...(shown === all ? [] : [CUT]), MADE].join("\n\n") };
}
