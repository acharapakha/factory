// public-text: this repo is public, so no tracked text may point into the owner's private
// design documents (their section numbers, ticket and review IDs). Run as CI runs it:
// `node scripts/public-text.ts` from the repo root; exit 1 lists each hit as file:line.
// Citations of public standards (RFC <n> plus its sections), Linear tickets (ACH-<n>)
// and ADR numbers are public and pass. A file with a NUL byte is skipped only when
// .gitattributes marks it binary; any other fails, so no leak hides behind a NUL.

import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync } from "node:fs";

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

/** Whether .gitattributes marks `file` binary (`binary` is set, as `*.png binary` does). */
function markedBinary(file: string): boolean {
  const out = execFileSync("git", ["check-attr", "-z", "binary", "--", file], { encoding: "utf8" });
  return out.split("\0")[2] === "set";
}

/** Each hit in the tracked regular files, relative to the repo root in `cwd`. */
function check(): string[] {
  const files = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" }).split("\0").filter(Boolean);
  return files.flatMap((file) => {
    if (!lstatSync(file).isFile()) return [];
    const bytes = readFileSync(file);
    if (bytes.includes(0)) {
      return markedBinary(file) ? [] : [`${file}: binary: has a NUL byte but .gitattributes does not mark it binary`];
    }
    return scan(bytes.toString("utf8")).map((f) => `${file}:${f.line}: ${f.rule}: ${f.match}`);
  });
}

if (import.meta.main) {
  const hits = check();
  if (hits.length > 0) {
    console.log(hits.join("\n"));
    console.error(
      `public-text: ${hits.length} reference${hits.length === 1 ? "" : "s"} to private documents. ` +
        "Rewrite each as a plain description of what it means (a public standard may keep its section); " +
          "mark a real binary file binary in .gitattributes.",
    );
    process.exitCode = 1;
  }
}
