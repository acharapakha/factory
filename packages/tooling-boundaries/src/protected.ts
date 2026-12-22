import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Finding } from "./checks.ts";
import { GENERATED_DIR } from "./generate.ts";

/**
 * Paths whose change loosens or redefines a boundary. Each needs a
 * CODEOWNERS line of its own, and the `boundaries` job summary lists every one a PR changes.
 */
export const PROTECTED_GLOBS = [
  "**/CHARTER.md",
  "packages/tooling-boundaries/**",
  "packages/domain-policy/**",
  "packages/domain-decisions/**",
  // The same units as folders of a shared package, whose package.json holds their exports.
  "packages/tooling/boundaries/**",
  "packages/tooling/package.json",
  "packages/domain/policy/**",
  "packages/domain/decisions/**",
  "packages/domain/package.json",
  "packages/packs/pack-core/**",
  "packages/packs/package.json",
  ".dependency-cruiser.cjs",
  "biome.json",
  "pnpm-workspace.yaml",
  "packages/contracts/schemas/**",
  "packages/contracts/published/**",
  "packages/contracts/scripts/frozen.ts",
  "packages/contracts/settings/keys.yaml",
  "packages/contracts/src/rules-pack.ts",
  "packages/pack-core/**",
  "scripts/public-text.ts",
  "scripts/isolation.ts",
  "scripts/isolation-reporter.ts",
  "packages/testkit/src/isolation-manifest.ts",
  "packages/platform-db/tests/postgres.sh",
  "packages/platform-db/tests/postgres.ts",
  ".github/**",
  "evals/**",
] as const;

export const CODEOWNERS = ".github/CODEOWNERS";

/** GitHub's limit for one step summary is 1 MiB; the diff is cut well below it. */
const MAX_DIFF_BYTES = 512 * 1024;

interface OwnersLine {
  readonly line: number;
  readonly pattern: string;
  readonly owners: readonly string[];
  readonly invalid: readonly string[];
}

const GH_USER = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
const GH_TEAM = /^[A-Za-z0-9](?:[A-Za-z0-9]|[-_](?=[A-Za-z0-9])){0,99}$/;
const EMAIL_LOCAL = /^[A-Za-z0-9_%+-]+(?:\.[A-Za-z0-9_%+-]+)*$/;
const DNS_LABEL = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;
const DNS_TLD = /^(?:[A-Za-z]{2,63}|xn--[A-Za-z0-9-]{1,59})$/;

function isCodeowner(token: string): boolean {
  if (token.startsWith("@")) {
    const handle = token.slice(1);
    const parts = handle.split("/");
    if (parts.length === 1) return GH_USER.test(handle);
    if (parts.length === 2) return GH_USER.test(parts[0] ?? "") && GH_TEAM.test(parts[1] ?? "");
    return false;
  }
  if (token.length > 254) return false;
  const parts = token.split("@");
  if (parts.length !== 2) return false;
  const [local = "", domain = ""] = parts;
  if (local.length === 0 || local.length > 64 || !EMAIL_LOCAL.test(local)) return false;
  if (domain.length === 0 || domain.length > 253) return false;
  const labels = domain.split(".");
  const tld = labels.at(-1);
  return labels.length >= 2 && tld !== undefined && labels.every((l) => DNS_LABEL.test(l)) && DNS_TLD.test(tld);
}

function parseCodeowners(text: string): OwnersLine[] {
  return text.split("\n").flatMap((raw, index): OwnersLine[] => {
    const [pattern, ...tokens] = raw.replace(/#.*$/, "").trim().split(/\s+/);
    if (pattern === undefined || pattern === "") return [];
    return [
      {
        line: index + 1,
        pattern,
        owners: tokens.filter(isCodeowner),
        invalid: tokens.filter((t) => !isCodeowner(t)),
      },
    ];
  });
}

/**
 * Whether a path falls under a protected glob, the way CODEOWNERS reads it: `**` also
 * crosses dot-folders (node's `matchesGlob` does not). Only the shapes above are used.
 */
export function isProtected(path: string, glob: string): boolean {
  if (glob.startsWith("**/")) return path === glob.slice(3) || path.endsWith(glob.slice(2));
  if (glob.endsWith("/**")) return path.startsWith(glob.slice(0, -2));
  return path === glob;
}

/** A CODEOWNERS pattern written for a glob: the glob itself, anchored at the root or not. */
const isLineFor = (glob: string, pattern: string): boolean => pattern === glob || pattern === `/${glob}`;

/**
 * C10: every protected glob has a CODEOWNERS line of its own with an owner, and no
 * owner-less line comes after it (CODEOWNERS applies the last matching line).
 */
export function checkProtectedOwners(root: string): Finding[] {
  const findings: Finding[] = [];
  const add = (detail: string): void => {
    findings.push({ check: "C10", rule: "protected-glob-unowned", file: CODEOWNERS, detail });
  };
  const path = join(root, CODEOWNERS);
  const lines = existsSync(path) ? parseCodeowners(readFileSync(path, "utf8")) : [];
  let firstProtected = Number.POSITIVE_INFINITY;
  for (const glob of PROTECTED_GLOBS) {
    const own = lines.filter((l) => isLineFor(glob, l.pattern)).at(-1);
    if (own === undefined) {
      add(`protected glob ${glob} has no line. Add "${glob.startsWith("**/") ? glob : `/${glob}`} <owner>"`);
    } else {
      firstProtected = Math.min(firstProtected, own.line);
      if (own.invalid.length > 0) {
        add(
          `line ${own.line} "${own.pattern}" names malformed owner ${own.invalid.join(", ")} for protected glob ${glob}. Use @user, @org/team or an email address`,
        );
      } else if (own.owners.length === 0) {
        add(`line ${own.line} "${own.pattern}" names no owner for protected glob ${glob}. Add an owner`);
      }
    }
  }
  for (const l of lines) {
    if (
      l.line > firstProtected &&
      (l.owners.length === 0 || l.invalid.length > 0) &&
      !PROTECTED_GLOBS.some((g) => isLineFor(g, l.pattern))
    ) {
      add(
        l.invalid.length > 0
          ? `line ${l.line} "${l.pattern}" names malformed owner ${l.invalid.join(", ")} after a protected line, so it can break that line's owner. Fix the owner or move it above the protected lines`
          : `line ${l.line} "${l.pattern}" has no owner and comes after a protected line, so it can remove that line's owner. Move it above the protected lines`,
      );
    }
  }
  return findings;
}

function git(root: string, args: readonly string[]): string {
  return execFileSync("git", ["-C", root, ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}

/** A code fence longer than any backtick run in `text`, so the text cannot close it. */
function fence(text: string): string {
  const longest = Math.max(0, ...[...text.matchAll(/`+/g)].map((m) => m[0].length));
  return "`".repeat(Math.max(3, longest + 1));
}

/**
 * The job summary for C10, as Markdown: every protected path changed between `base` and
 * HEAD, then the diff of the generated files. The import rules are in no generated file (C3
 * builds them from the charters), so the summary points at the charters for those. `base` must
 * be a revision, not an option.
 */
export function protectedSummary(root: string, base: string): string {
  if (base.startsWith("-")) throw new Error(`--base ${base} is not a revision`);
  const changed = git(root, ["diff", "--name-only", "--no-renames", "-z", "--end-of-options", base, "HEAD", "--"])
    .split("\0")
    .filter((p) => p !== "");
  const hits = changed.filter((p) => PROTECTED_GLOBS.some((glob) => isProtected(p, glob)));
  const lines = ["## Protected paths (C10)", ""];
  if (hits.length === 0) {
    lines.push("No protected paths changed.");
    return lines.join("\n");
  }
  const list = hits.join("\n");
  lines.push(
    `This change touches ${hits.length} protected path${hits.length === 1 ? "" : "s"}; it needs the owner's review.`,
    "",
    fence(list),
    list,
    fence(list),
    "",
    "### Generated diff",
    "",
    "Import rules are not in this diff: check C3 builds them from the charters, so review any charter listed above for them.",
    "",
  );
  let diff = git(root, ["diff", "--no-renames", "--end-of-options", base, "HEAD", "--", GENERATED_DIR]);
  if (diff === "") {
    lines.push("The generated files did not change.");
    return lines.join("\n");
  }
  if (Buffer.byteLength(diff) > MAX_DIFF_BYTES) {
    diff = `${Buffer.from(diff).subarray(0, MAX_DIFF_BYTES).toString("utf8")}\n… cut at ${MAX_DIFF_BYTES} bytes; run git diff locally for the rest.`;
  }
  const f = fence(diff);
  lines.push(`${f}diff`, diff.trimEnd(), f);
  return lines.join("\n");
}
