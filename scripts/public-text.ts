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
// This is for accidents, such as a recording made on someone's machine, not against a name
// hidden on purpose. Out of reach: compressed or encrypted content, a base64 payload shorter
// than twelve characters or broken by white space, and a name or its `@` written as escapes.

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

/** One path as written, so that `./home/page.ts` can be told from `/home/<name>`. */
const PATH = /[\p{L}\p{N}_.~/-]+/gu;
const HOME = /\/(?:Users|home)\/([\p{L}\p{N}_][\p{L}\p{N}._-]*)/gu;
/** A Windows user name may hold spaces, so it reaches to the end of its path component. */
const WINDOWS_HOME = /[A-Z]:[\\/]Users[\\/]([\p{L}\p{N}_][^\\/:*?"<>|\r\n]*)/giu;

/** `<pid>@<host>` as a word of its own; `node:26@sha256:<digest>` is an image. */
const IDENTITY = /(?<![\p{L}\p{N}.+_-])\d+@(?!sha\d+:)[A-Za-z0-9]/u;
/** The same between arbitrary bytes, where any may precede it and a short one occurs by chance. */
const IDENTITY_IN_BYTES = /(?<!\d)(\d+)@([A-Za-z0-9][A-Za-z0-9.-]*)/g;
const CHANCE_HOST = 8;
/** Enough when the byte before it holds its length, as in Temporal's binary format. */
const CHANCE_FRAMED_HOST = 3;

/** Either base64 alphabet. */
const BASE64 = /[A-Za-z0-9+/_-]+/g;
const BASE64_LENGTH = 12;
/** A payload may itself hold a payload. */
const BASE64_DEPTH = 3;

/** Whether `text` holds bytes that no text file has. */
function isBytes(text: string): boolean {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what tells bytes from text
  return /[\u0000-\u0008\u000e-\u001a\ufffd]/.test(text);
}

/** Whether `name` is a stand-in, also at the end of a sentence or a quotation. */
function isStandIn(name: string): boolean {
  let end = name.length;
  while (end > 0 && " .,;'`)".includes(name.charAt(end - 1))) end -= 1;
  return STAND_INS.has(name.slice(0, end));
}

function hasHome(text: string, bytes: boolean): boolean {
  // A string inside a string repeats its backslashes; a separator can be escaped or percent-encoded.
  const plain = text.replace(/\\+/g, "\\").replace(/\\\/|%2F/gi, "/");
  for (const [, name = ""] of plain.matchAll(WINDOWS_HOME)) if (!isStandIn(name)) return true;
  if (!plain.includes("/Users/") && !plain.includes("/home/")) return false;
  for (const { 0: path, index } of plain.matchAll(PATH)) {
    // A web address's page is not a folder.
    if (/https?:$/.test(plain.slice(Math.max(0, index - 6), index))) continue;
    // A relative path is not one either; "-I/home/<name>" is absolute. Between bytes, the one before can look like a letter.
    if (!bytes && !/^(?:-[A-Za-z])?\//.test(path)) continue;
    for (const [, name = ""] of path.matchAll(HOME)) if (!isStandIn(name)) return true;
  }
  return false;
}

function hasIdentity(text: string, bytes: boolean): boolean {
  if (!bytes) return IDENTITY.test(text);
  for (const { 1: pid = "", 2: host = "", index } of text.matchAll(IDENTITY_IN_BYTES)) {
    if (host.length >= CHANCE_HOST) return true;
    const at = index + pid.length;
    // The length can itself look like the first digit, and the byte after the host like a part of it.
    for (const start of [index, index + 1]) {
      const end = start + (start === 0 ? 0 : text.charCodeAt(start - 1));
      if (start < at && end - at > CHANCE_FRAMED_HOST && end <= at + 1 + host.length) return true;
    }
  }
  return false;
}

function kindsIn(text: string, depth: number): Set<PrivateKind> {
  const kinds = new Set<PrivateKind>();
  const bytes = isBytes(text);
  if (hasHome(text, bytes)) kinds.add("home-path");
  if (hasIdentity(text, bytes)) kinds.add("machine-identity");
  if (depth === 0) return kinds;
  for (const [run] of text.matchAll(BASE64)) {
    if (run.length < BASE64_LENGTH) continue;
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
  const found = text
    .split("\n")
    .flatMap((content, index) => [...kindsIn(content, BASE64_DEPTH)].map((kind) => ({ line: index + 1, kind })));
  if (!isBytes(text)) return found;
  // Between bytes a line break can be a length, so identities are looked for in the whole too.
  if (found.some((f) => f.kind === "machine-identity") || !hasIdentity(text, true)) return found;
  return [...found, { line: 1, kind: "machine-identity" }];
}

/** Whether .gitattributes marks `file` binary (`binary` is set, as `*.png binary` does). */
function markedBinary(file: string): boolean {
  const out = execFileSync("git", ["check-attr", "-z", "binary", "--", file], { encoding: "utf8" });
  return out.split("\0")[2] === "set";
}

/** Each hit in the tracked files, relative to the repo root in `cwd`. */
export function check(files: readonly string[], binary: typeof markedBinary = markedBinary): string[] {
  return files.flatMap((file, index) => {
    const inName = scanPrivate(file);
    // A name that holds a private one is not printed either: its place in `git ls-files` finds it.
    const shown = inName.length === 0 ? file : `(tracked file ${index + 1})`;
    const hits = inName.map((f) => `${shown}: ${f.kind} in the file's name`);
    // Git still tracks a file whose removal isn't committed yet. It has no text.
    const stat = lstatSync(file, { throwIfNoEntry: false });
    if (!stat) return hits;
    if (!stat.isFile() && !stat.isSymbolicLink()) return hits;
    const bytes = stat.isFile() ? readFileSync(file) : Buffer.from(readlinkSync(file));
    const text = bytes.toString("utf8");
    const found = scanPrivate(text);
    hits.push(...found.map((f) => `${shown}:${f.line}: ${f.kind}`));
    if (!stat.isFile()) return hits;
    if (bytes.includes(0)) {
      if (!binary(file)) hits.push(`${shown}: binary: has a NUL byte but .gitattributes does not mark it binary`);
      return hits;
    }
    // What a rule matched can be part of a private name on the same line.
    const withheld = new Set(found.map((f) => f.line));
    hits.push(...scan(text).map((f) => `${shown}:${f.line}: ${f.rule}${withheld.has(f.line) ? "" : `: ${f.match}`}`));
    return hits;
  });
}

export function publicText(
  files: readonly string[],
  binary = markedBinary,
  write = console.log,
  error = console.error,
) {
  const hits = check(files, binary);
  if (hits.length > 0) {
    write(hits.join("\n"));
    error(
      `public-text: ${hits.length} finding${hits.length === 1 ? "" : "s"}. ` +
        "Rewrite a reference to a private document as a plain description of what it means (a public standard may keep its section); " +
        "replace a home folder or <pid>@<host> with a stand-in such as /home/agent or worker; " +
        "mark a real binary file binary in .gitattributes.",
    );
    return 1;
  }
  return 0;
}
if (import.meta.main) {
  process.exitCode = publicText(
    execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" }).split("\0").filter(Boolean),
  );
}
