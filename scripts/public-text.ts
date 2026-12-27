// public-text: this repo is public, so no tracked text may point into the owner's private
// design documents (their section numbers, ticket and review IDs). Run as CI runs it:
// `node scripts/public-text.ts` from the repo root; exit 1 lists each hit as file:line.
// Citations of public standards (RFC <n> plus its sections), Linear tickets (ACH-<n>)
// and ADR numbers are public and pass. A file with a NUL byte skips these rules only when
// .gitattributes marks it binary; any other fails, so no leak hides behind a NUL.
//
// No tracked file may name a person's machine either: a home folder's path, or the
// `<pid>@<host>` identity Temporal writes into a recording. Those are looked for in every
// file, binary ones and base64 payloads included, and a hit never prints what it found.
// Compressed or encrypted content is out of reach.

import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync, readlinkSync } from "node:fs";

export type Rule = "design-doc" | "spec-section" | "spec-ticket" | "review-id" | "section-sign";

export interface Finding {
  readonly line: number;
  readonly rule: Rule;
  readonly match: string;
}

/** Not preceded by a letter or digit: unlike `\b`, an underscore before an ID does not hide it. */
const START = "(?<![A-Za-z0-9])";

/** The text after "RFC <n>" up to one of its section signs: "RFC 9457, " or "RFC 9457 §3 and ". */
const RFC_LEAD = "RFC \\d+(?:(?:,| and| or)? ?\u00a7 ?[\\d.]+)*(?:,| and| or)? ?";

/** Most specific first: a line is reported once, under the first rule it matches. */
const RULES: readonly { readonly rule: Rule; readonly pattern: RegExp }[] = [
  // A design document's name and a section of it.
  { rule: "design-doc", pattern: new RegExp(`${START}(?:A\\d|P\\d{2}) ?\u00a7 ?[\\d.]*`) },
  // A section of "the spec".
  { rule: "spec-section", pattern: new RegExp(`${START}spec ?\u00a7 ?[\\d.]*`, "i") },
  // A spec's ticket ID: phase, then task.
  { rule: "spec-ticket", pattern: new RegExp(`${START}P\\d{2}-T\\d+`) },
  // A design review's finding IDs.
  { rule: "review-id", pattern: new RegExp(`${START}(?:SF|DQ|AG|SR|G|D)-\\d+`) },
  // Any other section sign: only a public standard's citation may carry one.
  { rule: "section-sign", pattern: new RegExp(`(?<!${START}${RFC_LEAD})\u00a7 ?[\\d.]*`) },
];

/** Every line of `text` that points into a private document, with the rule it breaks. */
export function scan(text: string): Finding[] {
  return text.split("\n").flatMap((content, index): Finding[] => {
    for (const { rule, pattern } of RULES) {
      const match = pattern.exec(content);
      if (match !== null) return [{ line: index + 1, rule, match: match[0] }];
    }
    return [];
  });
}

export type PrivateKind = "home-path" | "machine-identity";

/** What was found and on which line; never the text itself, since CI logs are public too. */
export interface PrivateFinding {
  readonly line: number;
  readonly kind: PrivateKind;
}

/** Invented users of the tests and the sandbox image: their home folders are nobody's. */
const STAND_INS: ReadonlySet<string> = new Set(["a", "agent", "other", "sandbox", "some", "task", "x"]);

/** A path separator as written: plain, escaped inside a string (any depth) or percent-encoded. */
const SLASH = "(?:\\\\*/|%2F)";
const HOME = new RegExp(
  `(?:${SLASH}(?:Users|home)${SLASH}|[A-Za-z]:\\\\+[Uu]sers\\\\+)([\\p{L}\\p{N}_][\\p{L}\\p{N}._-]*)`,
  "gu",
);

/** `<pid>@<host>` as a word of its own. */
const IDENTITY = /(?<![\p{L}\p{N}.+_-])\d+@[A-Za-z0-9]/u;
/** The same between arbitrary bytes, where any may precede it and a short one occurs by chance. */
const IDENTITY_IN_BYTES = /\d+@[A-Za-z0-9][A-Za-z0-9.-]{7,}/;

/** Long enough to hold the shortest of these; either base64 alphabet. */
const BASE64 = /[A-Za-z0-9+/_-]{12,}/g;
/** A payload may itself hold a payload. */
const BASE64_DEPTH = 3;

/** Whether `text` holds bytes that no text file has. */
function isBytes(text: string): boolean {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what tells bytes from text
  return /[\u0000-\u0008\u000e-\u001a\ufffd]/.test(text);
}

function kindsIn(text: string, depth: number): Set<PrivateKind> {
  const kinds = new Set<PrivateKind>();
  for (const match of text.matchAll(HOME)) {
    // A sentence may end right after the name.
    const name = (match[1] ?? "").replace(/\.+$/, "");
    if (!STAND_INS.has(name)) kinds.add("home-path");
  }
  if ((isBytes(text) ? IDENTITY_IN_BYTES : IDENTITY).test(text)) kinds.add("machine-identity");
  if (depth === 0) return kinds;
  for (const [run] of text.matchAll(BASE64)) {
    // Text right before a payload can look like part of it, so each of the four alignments is read.
    for (let start = 0; start < 4; start += 1) {
      const decoded = Buffer.from(run.slice(start), "base64").toString("utf8");
      for (const kind of kindsIn(decoded, depth - 1)) kinds.add(kind);
    }
  }
  return kinds;
}

/** Every line of `text` that names a person's home folder or machine, also inside base64. */
export function scanPrivate(text: string): PrivateFinding[] {
  return text
    .split("\n")
    .flatMap((content, index) => [...kindsIn(content, BASE64_DEPTH)].map((kind) => ({ line: index + 1, kind })));
}

/** Whether .gitattributes marks `file` binary (`binary` is set, as `*.png binary` does). */
function markedBinary(file: string): boolean {
  const out = execFileSync("git", ["check-attr", "-z", "binary", "--", file], { encoding: "utf8" });
  return out.split("\0")[2] === "set";
}

function privateHits(file: string, text: string): string[] {
  return scanPrivate(text).map((f) => `${file}:${f.line}: ${f.kind}`);
}

/** Each hit in the tracked files, relative to the repo root in `cwd`. */
function check(): string[] {
  const files = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" }).split("\0").filter(Boolean);
  return files.flatMap((file) => {
    const stat = lstatSync(file);
    if (stat.isSymbolicLink()) return privateHits(file, readlinkSync(file));
    if (!stat.isFile()) return [];
    const bytes = readFileSync(file);
    const text = bytes.toString("utf8");
    const hits = privateHits(file, text);
    if (!bytes.includes(0)) return [...scan(text).map((f) => `${file}:${f.line}: ${f.rule}: ${f.match}`), ...hits];
    if (markedBinary(file)) return hits;
    return [`${file}: binary: has a NUL byte but .gitattributes does not mark it binary`, ...hits];
  });
}

if (import.meta.main) {
  const hits = check();
  if (hits.length > 0) {
    console.log(hits.join("\n"));
    console.error(
      `public-text: ${hits.length} finding${hits.length === 1 ? "" : "s"}. ` +
        "Rewrite a reference to a private document as a plain description of what it means (a public standard may keep its section); " +
        "replace a home folder or <pid>@<host> with a stand-in such as /home/agent or worker; " +
        "mark a real binary file binary in .gitattributes.",
    );
    process.exitCode = 1;
  }
}
