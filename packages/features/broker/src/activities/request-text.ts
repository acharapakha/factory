import type { ChangeSummary } from "@acharapakha/factory-contracts";
import { type ChangedFile, criticalChange } from "@acharapakha/factory-domain/policy";
import type { PublishedChange } from "./published.ts";

export interface PullRequestText {
  readonly title: string;
  readonly body: string;
}

/** Written before anybody decides, so it names no approver. */
const MADE = "This change was made by the factory and approved there.";
const NO_SUBJECT = "Change without a commit message";
const CUT = "The summary was shortened.";
/** How many characters are taken, and how long they may get. GitHub takes 256 characters. */
const TITLE = { characters: 100, room: 256 };
/** GitHub takes 65,536 characters, and the owner's card has to show the text in as many, besides everything else. */
// Leave space for the headings, review, file warnings and footer, even on a full card.
const MESSAGES = { characters: 8_500, room: 18_000 };
const SUMMARY = { characters: 2_500, room: 8_000 };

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

interface Facts {
  joined?: boolean;
  files?: ChangeSummary["files"];
  checks?: (quote: (text: string) => string) => string[];
  review?: keyof typeof REVIEW;
  critical?: { files: readonly ChangedFile[]; paths: readonly string[] };
}
const REVIEW = {
  none: "No second agent reviewed this change.",
  missing: "No valid second review is available for this commit.",
  ask_owner: "A second agent raised an objection.",
  approve: "A second agent reviewed this change and raised no objection.",
};

const WITHHELD = "[private path withheld]";
function publicLine(text: string) {
  const line = plain(text).replace(/[\n\t]/g, " ");
  return /(?:[\\/](?:Users|home)[\\/]|~[\\/])/i.test(line) ? WITHHELD : line;
}

// A single line, with a delimiter longer than every run inside it. Padding separates adjacent backticks.
function code(text: string) {
  const line = publicLine(text);
  let length = 1;
  for (const [run] of line.matchAll(/`+/g)) length = Math.max(length, run.length + 1);
  if (!line || length > 1000) return "[withheld]";
  const fence = "`".repeat(length);
  return length === 1 ? `\`${line}\`` : `${fence} ${line} ${fence}`;
}

// Ordinary sentences stay prose. Anything that could be Markdown, a reference or a link stays in code.
function prose(text: string) {
  return text === WITHHELD || (/^\p{L}[\p{L}\p{M}\p{N} ,.'!?]*$/u.test(text) && !/\.\S|\b[0-9a-f]{7,}\b/i.test(text))
    ? text
    : code(text);
}

/** The first subject names the change. The last writer explains the whole result, including corrections. */
export function pullRequestText(commits: PublishedChange["commits"], facts: Facts = {}): PullRequestText {
  const messages = commits.map(({ message }) => plain(message)).filter(Boolean);
  const subject = publicLine(messages[0]?.split("\n", 1)[0] ?? NO_SUBJECT);
  const title = titleOf(subject.replace(/[@#](?=\S)|gh-(?=\d)|www\.(?=\S)|:(?=\/\/)/gi, "$& "));
  const last = messages.at(-1) ?? NO_SUBJECT;
  // A join folds the original messages into one, separated by blank lines. Writers give one paragraph.
  const body = last.slice(last.indexOf("\n") + 1);
  const words = publicLine(facts.joined ? (body.split("\n\n").at(-1) ?? body) : body);
  const shown = startOf(words, SUMMARY, inBlock);
  const parts = ["## Summary", `> ${prose(shown)}`, ...(shown === words ? [] : [CUT])];
  // Never cut inside a file or command, where the end of a code span could be lost.
  const append = (rows: string[], total = rows.length) => {
    const kept: string[] = [];
    for (const row of rows) {
      const next = [...parts, ...kept, row].join("\n\n");
      if (startOf(next, MESSAGES, grown) !== next) break;
      kept.push(row);
    }
    if (kept.length < total) kept.push(`- and ${total - kept.length} more`);
    parts.push(kept.join("\n"));
  };
  const files = facts.files ?? [];
  if (files.length) {
    const rows = files
      .slice(0, 10)
      .map(
        ({ path, additions, deletions, binary }) =>
          `- ${code(path)} ${binary ? "(binary)" : `+${additions} -${deletions}`}`,
      );
    append(rows, files.length);
  }
  if (facts.checks || facts.review) {
    parts.push("## Evidence");
    const [heading, ...results] = facts.checks?.(code) ?? [];
    if (heading) parts.push(heading);
    if (results.length) append(results.map((line) => `- ${line.trim()}`));
    if (facts.review) parts.push(`- ${REVIEW[facts.review]}`);
  }
  // The final mark also needs gate findings, which don't exist until after the proposal.
  if (facts.critical) {
    const hits = criticalChange(facts.critical.files, facts.critical.paths);
    parts.push("## Merge Danger");
    if (hits.length) parts.push("Critical under the file rules.", hits.map((hit) => `- ${hit.reason}`).join("\n"));
    else parts.push("No fixed file rule flagged this change.");
  }
  return { title, body: [...parts, MADE].join("\n\n") };
}
