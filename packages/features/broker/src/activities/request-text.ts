import type { ChangeSummary } from "@acharapakha/factory-contracts";
import { type ChangedFile, criticalChange } from "@acharapakha/factory-domain/policy";
import type { PublishedChange } from "./published.ts";

export interface PullRequestText {
  readonly title: string;
  readonly body: string;
}

/** Written before anybody decides, so it names no approver. */
const MADE = "This change was made by the factory.";
const NO_SUBJECT = "Change without a commit message";
const CUT = "The summary was shortened.";
/** How many characters are taken, and how long they may get. GitHub takes 256 characters. */
const TITLE = { characters: 100, room: 256 };
/** GitHub takes 65,536 characters, and the owner's card has to show the text in as many, besides everything else. */
// Leave space for the headings, review, file warnings and footer, even on a full card.
const MESSAGES = { characters: 8_500, room: 18_000 };
const SUMMARY = { lines: 6, characters: 2_500, room: 8_000 };
const SECTIONS = { lines: 80, characters: 6_000 };

/** The most that a character can become: `&` is escaped to five, and the card's quotes make no other one longer. */
const grown = (sign: string) => (/[!-/:-@[-`{-~]/.test(sign) ? 5 : sign === "\n" ? 2 : sign.length);
/** Each word may need two backticks, and each literal backtick can lengthen both delimiters. */
const inSummary = (sign: string) => (sign === "`" ? 15 : /\s/.test(sign) ? 12 : grown(sign));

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
  const start = startOf(subject, { characters: TITLE.characters - 1, room: TITLE.room - 1 }, grown);
  // Cutting a word can leave what looks like a commit ID.
  return `${start.replace(/\b([0-9a-f]{6})[0-9a-f]+$/i, "$1")}\u2026`;
}

/** Without invisible or broken signs, and without the start of a hidden comment: by such a one the connector finds its own work. */
const plain = (message: string) =>
  message
    .replace(/\r\n?/g, "\n")
    .replace(/[^\P{Cc}\n\t]|[\p{Cf}\p{Cs}\p{Default_Ignorable_Code_Point}\u2028\u2029\u2800]/gu, " ")
    .replaceAll("<!--", "<! --")
    .trim();

interface Facts {
  files?: ChangeSummary["files"];
  checks?: (quote: (text: string) => string) => { lines: string[]; failedOrUnfinished: number };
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
  const paths = line.replace(/\\+\/|%2f|%5c|\\+/gi, "/");
  return /(?<![\p{L}\p{N}_./-])\/+(?:Users|home)\/|(?<![\p{L}\p{N}_.-])~\//iu.test(paths) ? WITHHELD : line;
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

// Guard the start of prose, including the text inside a list item.
const BLOCK = /^(?:\+|:?-+:?|=+|\d+[.)]|\[.*)$/;
const MARKUP = /[\\`@#<>&*~|$]|!\[|\[[!^]|\]\(|:[\w+-]+:|(?<!\w)_|_(?!\w)/;
const LINK = /:\/\/|www\.\S|\.[\p{L}\p{N}]|\bgh-\d|\b[0-9a-f]{7,}\b/iu;

function safeWords(text: string) {
  // Keep a single-backtick span together even when it contains spaces. Check its surroundings too.
  return text.replace(/(?:`[^`]+`|\S)+/g, (word, offset: number) => {
    const outside = word.replace(/`[^`]+`/g, " ");
    if (offset === 0 && BLOCK.test(word)) return code(word);
    if (word.includes("``") || MARKUP.test(outside) || LINK.test(outside)) return code(word);
    return word;
  });
}

function prose(line: string) {
  if (!line) return ">";
  if (line.startsWith("- ")) return `> - ${safeWords(line.slice(2).trimStart())}`;
  return `> ${safeWords(line)}`;
}

const HEADING = /^## +\S/m;
const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
// Mermaid supports Markdown labels, entity escapes and its own link and image syntax.
const UNSAFE_DIAGRAM =
  /\bclick\b|:\/\/|\b(?:www\.|mailto:)\S|%%\{|<[/!?a-z]|\]\s*[([]|&(?:#|[a-z]+;)|#(?:\d+|[a-z]+);|\b(?:href|img|src)\s*[:(]/i;
const SEQUENCE_LINK = /(?:^|;)[ \t]*links?[ \t]+[^:\n]+:/im;

function sectionProse(lines: string[]) {
  let indent = "";
  return lines
    .map((line) => {
      const clean = publicLine(line);
      const list = /^([ \t]*)([-+*]|\d{1,9}[.)])[ \t]+(\S.*)$/.exec(line);
      if (!list || clean === WITHHELD) return safeWords(clean);

      const [, leading, marker = "-", text = ""] = list;
      const prefix = /^\d/.test(marker) ? marker : "-";
      if (leading && indent) return `${indent}${prefix} ${safeWords(publicLine(text))}`;
      indent = " ".repeat(prefix.length + 1);
      return `${prefix} ${safeWords(publicLine(text))}`;
    })
    .join("\n");
}

function sectionParts(body: string) {
  if (!HEADING.test(body)) return undefined;
  const lines = body.split("\n");
  const parts: string[] = [];
  let found = false;
  let usedLines = 0;
  let usedCharacters = 0;
  let cut = false;
  for (let index = 0; index < lines.length; ) {
    const line = lines[index] ?? "";
    const start = index++;
    const fence = FENCE.exec(line);
    const heading = HEADING.test(line);
    let closed = false;
    if (fence) {
      const marker = fence[1] ?? "";
      while (index < lines.length) {
        const end = FENCE.exec(lines[index++] ?? "");
        if (end?.[1]?.startsWith(marker) && !end[2]?.trim()) {
          closed = true;
          break;
        }
      }
    } else if (heading) {
      found = true;
    } else if (!found || !line.trim()) {
      continue;
    } else {
      while (index < lines.length) {
        const next = lines[index] ?? "";
        if (!next.trim() || HEADING.test(next) || FENCE.test(next)) break;
        index++;
      }
    }
    if (!found) continue;

    const block = lines.slice(start, index);
    const gap = parts.length ? 2 : 0;
    usedLines += block.length + (gap ? 1 : 0);
    usedCharacters += block.join("\n").length + gap;
    if (usedLines > SECTIONS.lines || usedCharacters > SECTIONS.characters) {
      cut = true;
      break;
    }

    let rendered: string;
    if (heading) {
      rendered = `## ${safeWords(publicLine(line.slice(3)))}`;
    } else if (fence) {
      const marker = fence[1] ?? "";
      const diagram = block
        .slice(1, closed ? -1 : undefined)
        .map((row) => (publicLine(row) === WITHHELD ? WITHHELD : row.trimEnd()))
        .join("\n");
      const safe =
        closed &&
        fence[2]?.trim() === "mermaid" &&
        !UNSAFE_DIAGRAM.test(diagram) &&
        !SEQUENCE_LINK.test(diagram) &&
        !diagram.includes(WITHHELD);
      rendered = `${marker}${safe ? "mermaid" : "text"}\n${diagram}\n${marker}`;
    } else {
      rendered = sectionProse(block);
    }
    const next = [...parts, rendered].join("\n\n");
    if (
      next.length > SECTIONS.characters ||
      startOf(next, MESSAGES, grown) !== next ||
      next.split("\n").length > SECTIONS.lines
    ) {
      cut = true;
      break;
    }
    parts.push(rendered);
  }
  return found ? (cut ? [...parts, CUT] : parts) : undefined;
}

/** The first subject names the change. The last writer explains the whole result, including corrections. */
export function pullRequestText(commits: PublishedChange["commits"], facts: Facts = {}): PullRequestText {
  const messages = commits.map(({ message }) => plain(message)).filter(Boolean);
  const subject = publicLine(messages[0]?.split("\n", 1)[0] ?? NO_SUBJECT);
  const title = titleOf(
    subject
      .replace(/@(?=\S)/g, "＠")
      .replace(/#(?=\S)/g, "＃")
      .replace(/gh-(?=\d)|www\.(?=\S)|:(?=\/\/|[\w+-]+:)/gi, "$& ")
      .replace(/\b[0-9a-f]{7,}\b/gi, (id) => id.replace(/.{6}(?=.)/g, "$& ")),
  );
  const last = messages.at(-1) ?? NO_SUBJECT;
  const subjectEnd = last.indexOf("\n");
  const summary = last.slice(subjectEnd + 1);
  const sections = subjectEnd >= 0 ? sectionParts(summary) : undefined;
  const parts = [...(sections ?? []), "## Summary"];
  if (!sections) {
    const lines = summary.trim().split("\n", SUMMARY.lines + 1);
    const words = lines.slice(0, SUMMARY.lines).map(publicLine).join("\n");
    const shown = startOf(words, SUMMARY, inSummary);
    parts.push(shown.trimEnd().split("\n").map(prose).join("\n"));
    if (shown !== words || lines.length > SUMMARY.lines) parts.push(CUT);
  }
  // Never cut inside a file or command, where the end of a code span could be lost.
  const append = (rows: string[], total: number, failedOrUnfinished = 0) => {
    const kept: string[] = [];
    for (const row of rows) {
      const next = [...parts, ...kept, row].join("\n\n");
      if (startOf(next, MESSAGES, grown) !== next) break;
      kept.push(row);
    }
    if (kept.length < total) {
      // Failed and unfinished checks come first.
      const missed = failedOrUnfinished - kept.length;
      kept.push(`- and ${total - kept.length} more${missed > 0 ? ` (${missed} failed or unfinished)` : ""}`);
    }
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
    const checks = facts.checks?.(code);
    const [heading, ...results] = checks?.lines ?? [];
    if (heading) parts.push(heading);
    const rows = results.map((line) => `- ${line.trim()}`);
    if (rows.length) append(rows, rows.length, checks?.failedOrUnfinished);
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
