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
const SECTIONS = { lines: 80, characters: 6_000, room: 16_000 };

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

// Only the quote and a single bullet are ours. Guard the start again inside a bullet.
const BLOCK = /^(?:\+|:?-+:?|=+|\d+[.)]|\[.*)$/;
const MARKUP = /[\\`@#<>&*~|$]|!\[|\[[!^]|\]\(|:[\w+-]+:|(?<!\w)_|_(?!\w)/;
const LINK = /:\/\/|www\.\S|\.[\p{L}\p{N}]|\bgh-\d|\b[0-9a-f]{7,}\b/iu;
const UNSAFE_MERMAID =
  /:\/\/|\bwww\.\S|\b(?:javascript|data|mailto|vbscript):|\]\(|^\s*\[[^\]]+\]:|(?:^|;)\s*links?\b|\bclick\b|%%\s*\{|<[A-Za-z/!?]|&(?:#\d+|#x[0-9a-f]+|[a-z][a-z0-9]*);|(?<!:)#(?:\d+|x[0-9a-f]+|lt|gt|amp|quot|apos);/iu;

function wordsOf(text: string) {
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
  const bullet = line.startsWith("- ");
  const text = bullet ? line.slice(2).trimStart() : line;
  const words = wordsOf(text);
  return bullet ? `> - ${words}` : `> ${words}`;
}

function sectionsOf(body: string) {
  const rawLines = body.split("\n");
  const units: { text: string; lines: number }[] = [];
  let hasHeading = false;
  let listIndent = 0;
  let itemIndent = 0;
  let afterBlank = false;
  let codeFence: { sign: string; length: number } | undefined;
  for (let i = 0; i < rawLines.length; i += 1) {
    const raw = rawLines[i] ?? "";
    if (codeFence) {
      const close = raw.match(/^ {0,3}(`{3,}|~{3,}) *$/);
      if (close?.[1]?.[0] === codeFence.sign && close[1].length >= codeFence.length) codeFence = undefined;
      units.push({ text: raw.trim() ? wordsOf(publicLine(raw)) : "", lines: 1 });
      continue;
    }
    const open = raw.match(/^ {0,3}(`{3,}|~{3,}) *mermaid *$/i);
    if (open?.[1]) {
      const sign = open[1][0] ?? "`";
      let end = i + 1;
      while (end < rawLines.length) {
        const close = rawLines[end]?.match(/^ {0,3}(`{3,}|~{3,}) *$/);
        if (close?.[1]?.[0] === sign && close[1].length >= open[1].length) break;
        end += 1;
      }
      if (end < rawLines.length) {
        listIndent = 0;
        itemIndent = 0;
        afterBlank = false;
        const inner: string[] = [];
        let safe = rawLines[i + 1]?.trim() !== "---";
        let fenceLength = 3;
        for (const row of rawLines.slice(i + 1, end)) {
          if (publicLine(row) === WITHHELD) {
            inner.push(WITHHELD);
            safe = false;
            continue;
          }
          const line = row.replace(/\t/g, " ").trimEnd();
          let maxRun = 0;
          for (const [run] of line.matchAll(/`+/g)) maxRun = Math.max(maxRun, run.length);
          if (maxRun >= 1000) {
            inner.push("[withheld]");
            safe = false;
            continue;
          }
          fenceLength = Math.max(fenceLength, maxRun + 1);
          inner.push(line);
          if (UNSAFE_MERMAID.test(line)) safe = false;
        }
        const fence = "`".repeat(fenceLength);
        units.push({ text: [safe ? `${fence}mermaid` : fence, ...inner, fence].join("\n"), lines: end - i + 1 });
        i = end;
        continue;
      }
    }
    const otherFence = raw.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
    if (otherFence?.[1] && !(otherFence[1][0] === "`" && otherFence[2]?.includes("`"))) {
      listIndent = 0;
      itemIndent = 0;
      afterBlank = false;
      codeFence = { sign: otherFence[1][0] ?? "`", length: otherFence[1].length };
      units.push({ text: wordsOf(publicLine(raw)), lines: 1 });
      continue;
    }
    if (!raw.trim()) {
      afterBlank = true;
      units.push({ text: "", lines: 1 });
      continue;
    }
    const heading = raw.match(/^## +(\S.*)$/);
    if (heading?.[1]) {
      hasHeading = true;
      listIndent = 0;
      itemIndent = 0;
      afterBlank = false;
      units.push({ text: `## ${wordsOf(publicLine(heading[1]))}`, lines: 1 });
      continue;
    }
    const expanded = raw.replace(/^[ \t]+/, (spaces) => spaces.replaceAll("\t", "  "));
    const item = expanded.match(/^( *)([-*]|\d{1,2}\.) +(\S.*)$/);
    if (item?.[2] && item[3]) {
      const [, spaces = "", marker, rest] = item;
      const nested = spaces.length >= 2 && listIndent > 0;
      if (!nested) listIndent = marker.length + 1;
      const prefix = nested ? `${" ".repeat(listIndent)}${marker} ` : `${marker} `;
      itemIndent = prefix.length;
      afterBlank = false;
      units.push({ text: `${prefix}${wordsOf(publicLine(rest))}`, lines: 1 });
      continue;
    }
    const indent = expanded.match(/^ */)?.[0].length ?? 0;
    if (listIndent > 0 && indent >= 2) {
      if (afterBlank && indent < itemIndent) itemIndent = listIndent;
      afterBlank = false;
      units.push({ text: `${" ".repeat(itemIndent)}${wordsOf(publicLine(raw))}`, lines: 1 });
      continue;
    }
    if (afterBlank) {
      listIndent = 0;
      itemIndent = 0;
    }
    afterBlank = false;
    units.push({ text: wordsOf(publicLine(raw)), lines: 1 });
  }
  if (!hasHeading) return undefined;

  const kept: string[] = [];
  let lineCount = 0;
  let cut = false;
  for (const unit of units) {
    const nextLines = lineCount + unit.lines;
    const nextText = [...kept, unit.text].join("\n");
    if (nextLines > SECTIONS.lines || startOf(nextText, SECTIONS, grown) !== nextText) {
      cut = true;
      break;
    }
    kept.push(unit.text);
    lineCount = nextLines;
  }
  while (kept.at(-1) === "") kept.pop();
  return { text: kept.join("\n"), cut };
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
  const breakAt = last.indexOf("\n");
  const sections = breakAt < 0 ? undefined : sectionsOf(last.slice(breakAt + 1).trim());
  const parts: string[] = [];
  if (sections) {
    if (sections.text) parts.push(sections.text);
    if (sections.cut) parts.push(CUT);
  } else {
    const summary = last.slice(breakAt + 1);
    const lines = summary.trim().split("\n", SUMMARY.lines + 1);
    const words = lines.slice(0, SUMMARY.lines).map(publicLine).join("\n");
    const shown = startOf(words, SUMMARY, inSummary);
    parts.push("## Summary", shown.trimEnd().split("\n").map(prose).join("\n"));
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
    if (sections) parts.push("## Summary");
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
