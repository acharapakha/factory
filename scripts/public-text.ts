// public-text: this repo is public, so no tracked text may point into the owner's private
// design documents (their section numbers, ticket and review IDs). Run as CI runs it:
// `node scripts/public-text.ts` from the repo root; exit 1 lists each hit as file:line.
// Citations of public standards (RFC <n> plus a section sign), Linear tickets (ACH-<n>)
// and ADR numbers are public and pass.

import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync } from "node:fs";

export type Rule = "design-doc" | "spec-section" | "spec-ticket" | "review-id" | "section-sign";

export interface Finding {
  readonly line: number;
  readonly rule: Rule;
  readonly match: string;
}

/** Most specific first: a line is reported once, under the first rule it matches. */
const RULES: readonly { readonly rule: Rule; readonly pattern: RegExp }[] = [
  // A design document's name and a section of it.
  { rule: "design-doc", pattern: /\b(?:A\d|P\d{2}) ?\u00a7 ?[\d.]*/ },
  // A section of "the spec".
  { rule: "spec-section", pattern: /\bspec ?\u00a7 ?[\d.]*/i },
  // A spec's ticket ID: phase, then task.
  { rule: "spec-ticket", pattern: /\bP\d{2}-T\d+\b/ },
  // A design review's finding IDs.
  { rule: "review-id", pattern: /\b(?:SF|DQ|AG|SR|G|D)-\d+\b/ },
  // Any other section sign: only a public standard's citation may carry one.
  { rule: "section-sign", pattern: /(?<!\bRFC \d+ )\u00a7 ?[\d.]*/ },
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

/** Tracked regular files that hold text (no NUL byte), relative to the repo root in `cwd`. */
function trackedText(): { readonly file: string; readonly text: string }[] {
  const files = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" }).split("\0").filter(Boolean);
  return files.flatMap((file) => {
    if (!lstatSync(file).isFile()) return [];
    const bytes = readFileSync(file);
    return bytes.includes(0) ? [] : [{ file, text: bytes.toString("utf8") }];
  });
}

if (import.meta.main) {
  const hits = trackedText().flatMap(({ file, text }) =>
    scan(text).map((f) => `${file}:${f.line}: ${f.rule}: ${f.match}`),
  );
  if (hits.length > 0) {
    console.log(hits.join("\n"));
    console.error(
      `public-text: ${hits.length} reference${hits.length === 1 ? "" : "s"} to private documents. ` +
        "Rewrite each as a plain description of what it means (a public standard may keep its section).",
    );
    process.exitCode = 1;
  }
}
