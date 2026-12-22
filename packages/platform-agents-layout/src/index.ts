// Checks that `.agents` holds the one real copy of shared skills and agent files and that
// `.claude` only links to them. Read-only: it uses lstat, readlink and realpath and never
// follows a link it has not checked.

import { lstatSync, readdirSync, readFileSync, readlinkSync, realpathSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, posix, resolve, sep } from "node:path";
import { parse } from "yaml";

export const RULES = [
  "duplicate-real-copy",
  "absolute-symlink",
  "symlink-escape",
  "broken-symlink",
  "missing-symlink",
  "missing-skill-md",
  "invalid-frontmatter",
] as const;
export type Rule = (typeof RULES)[number];

export interface Finding {
  readonly rule: Rule;
  /** Relative to the root, with `/` separators. */
  readonly path: string;
  readonly what: string;
  readonly fix: string;
}

export interface Options {
  /** `user` is a home folder, which also holds Claude state a repo must not. */
  readonly scope: "repo" | "user";
  /** Every skill in `.agents/skills` must have its link in `.claude/skills`. */
  readonly requireClaudeLinks: boolean;
}

export interface Report {
  /** Ordered by path, then rule. */
  readonly findings: readonly Finding[];
  readonly skills: number;
  /** Real files under `.agents`, outside `skills`. */
  readonly sharedFiles: number;
  readonly agentsPresent: boolean;
  readonly claudePresent: boolean;
}

type Kind = "file" | "dir" | "link" | "other";
interface Entry {
  readonly path: string;
  readonly kind: Kind;
}

const AGENTS = ".agents";
const CLAUDE = ".claude";
const SKILLS = `${AGENTS}/skills`;
const CLAUDE_SKILLS = `${CLAUDE}/skills`;

/** Real files and folders `.claude` may hold on its own, by name directly under it. */
const CLAUDE_OWN = ["settings.json", "settings.local.json", "hooks", "CLAUDE.md"];
const CLAUDE_OWN_USER = ["synced", "projects", "statsig", "cache"];

function kindOf(path: string): Kind | "absent" {
  try {
    const stat = lstatSync(path);
    if (stat.isSymbolicLink()) return "link";
    if (stat.isDirectory()) return "dir";
    return stat.isFile() ? "file" : "other";
  } catch (error) {
    if (error instanceof Error && Reflect.get(error, "code") === "ENOENT") return "absent";
    throw error;
  }
}

/** Every entry under `rel`, links not followed, in name order. */
function walk(base: string, rel: string, into: Entry[]): void {
  for (const dirent of readdirSync(join(base, rel), { withFileTypes: true }).sort((a, b) =>
    a.name < b.name ? -1 : 1,
  )) {
    const path = posix.join(rel, dirent.name);
    const kind: Kind = dirent.isSymbolicLink()
      ? "link"
      : dirent.isDirectory()
        ? "dir"
        : dirent.isFile()
          ? "file"
          : "other";
    into.push({ path, kind });
    if (kind === "dir") walk(base, path, into);
  }
}

function frontmatterProblem(text: string, skill: string): string | undefined {
  const lines = text.split(/\r?\n/);
  if (lines[0] !== "---") return "it has no YAML frontmatter";
  const end = lines.indexOf("---", 1);
  if (end < 0) return "its YAML frontmatter is not closed";
  let data: unknown;
  try {
    data = parse(lines.slice(1, end).join("\n"));
  } catch {
    return "its YAML frontmatter does not parse";
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) return "its YAML frontmatter is not a mapping";
  const name: unknown = Reflect.get(data, "name");
  const description: unknown = Reflect.get(data, "description");
  if (typeof name !== "string" || name === "") return "its frontmatter has no name";
  if (typeof description !== "string" || description.trim() === "") return "its frontmatter has no description";
  if (name !== skill) return `its frontmatter name is "${name}", not "${skill}"`;
  return undefined;
}

/** Throws when the check cannot run (no such root, or `.agents` or `.claude` is not a folder or link). */
export function verifyAgentsLayout(root: string, options: Options): Report {
  const base = realpathSync(root);
  if (!statSync(base).isDirectory()) throw new Error(`${root} is not a directory`);
  const inside = (path: string): boolean => path === base || path.startsWith(base + sep);
  const findings: Finding[] = [];
  const add = (rule: Rule, path: string, what: string, fix: string): void => {
    findings.push({ rule, path, what, fix });
  };

  const tops: Record<string, boolean> = {};
  const entries: Entry[] = [];
  for (const top of [AGENTS, CLAUDE]) {
    const kind = kindOf(join(base, top));
    tops[top] = kind !== "absent";
    if (kind === "dir") walk(base, top, entries);
    else if (kind === "link") entries.push({ path: top, kind });
    else if (kind !== "absent") throw new Error(`${top} is not a folder`);
  }

  for (const entry of entries) {
    if (entry.kind === "link") checkLink(entry.path);
  }

  function checkLink(path: string): void {
    const abs = join(base, path);
    const raw = readlinkSync(abs);
    let real: string | undefined;
    try {
      real = realpathSync(abs);
    } catch {
      real = undefined;
    }
    // A target that exists is judged by where it finally resolves; a missing one by its written path.
    const where = real ?? resolve(dirname(abs), raw);
    if (!inside(where)) {
      add("symlink-escape", path, `its target ${raw} leaves the repo`, "Point it at a path inside the repo");
    } else if (real === undefined) {
      add("broken-symlink", path, `its target ${raw} is missing or loops`, "Remove it or point it at an existing path");
    } else if (path.startsWith(`${CLAUDE}/`) && isAbsolute(raw) && (real + sep).startsWith(join(base, AGENTS) + sep)) {
      const target = posix.relative(posix.dirname(path), real.slice(base.length + 1));
      add(
        "absolute-symlink",
        path,
        "it links to .agents with an absolute target",
        `Replace it with the relative link ${target}`,
      );
    } else if (posix.dirname(path) === CLAUDE_SKILLS && !statSync(real).isDirectory()) {
      add(
        "broken-symlink",
        path,
        "a skill link must point at a skill folder",
        "Point it at the folder under .agents/skills",
      );
    }
  }

  // `.claude/skills/<name>`: only links. Elsewhere in `.claude`: a real file that `.agents` also has is a copy.
  const own = new Set(options.scope === "user" ? [...CLAUDE_OWN, ...CLAUDE_OWN_USER] : CLAUDE_OWN);
  for (const entry of entries) {
    if (!entry.path.startsWith(`${CLAUDE}/`) || entry.kind === "link") continue;
    const inClaude = entry.path.slice(CLAUDE.length + 1);
    const top = inClaude.split("/")[0] ?? "";
    if (posix.dirname(entry.path) === CLAUDE_SKILLS) {
      if (options.scope === "user" && inClaude === "skills/synced") continue;
      add(
        "duplicate-real-copy",
        entry.path,
        `a real ${entry.kind === "dir" ? "folder" : "file"} was found instead of a link`,
        `Remove it and link ../../${SKILLS}/${posix.basename(entry.path)}`,
      );
    } else if (
      entry.kind === "file" &&
      top !== "skills" &&
      !own.has(top) &&
      kindOf(join(base, AGENTS, inClaude)) !== "absent"
    ) {
      add(
        "duplicate-real-copy",
        entry.path,
        `a real file was found, and ${AGENTS}/${inClaude} holds the same path`,
        `Remove it and link ${posix.relative(dirname(entry.path), `${AGENTS}/${inClaude}`)}`,
      );
    }
  }

  let skills = 0;
  for (const entry of entries) {
    if (posix.dirname(entry.path) !== SKILLS || entry.kind !== "dir") continue;
    skills += 1;
    const name = posix.basename(entry.path);
    const md = `${entry.path}/SKILL.md`;
    if (kindOf(join(base, md)) !== "file") {
      add("missing-skill-md", entry.path, "it has no readable SKILL.md", `Add ${md}`);
    } else {
      const problem = frontmatterProblem(readFileSync(join(base, md), "utf8"), name);
      if (problem !== undefined)
        add(
          "invalid-frontmatter",
          md,
          problem,
          "Start it with --- name and description --- frontmatter naming the folder",
        );
    }
    if (options.requireClaudeLinks && kindOf(join(base, CLAUDE_SKILLS, name)) === "absent") {
      add(
        "missing-symlink",
        entry.path,
        `${CLAUDE_SKILLS}/${name} does not exist`,
        `Link ${CLAUDE_SKILLS}/${name} to ../../${entry.path}`,
      );
    }
  }

  findings.sort((a, b) => (a.path === b.path ? (a.rule < b.rule ? -1 : 1) : a.path < b.path ? -1 : 1));
  const sharedFiles = entries.filter(
    (entry) => entry.kind === "file" && entry.path.startsWith(`${AGENTS}/`) && !entry.path.startsWith(`${SKILLS}/`),
  ).length;
  return { findings, skills, sharedFiles, agentsPresent: tops[AGENTS] === true, claudePresent: tops[CLAUDE] === true };
}

export function formatFinding(finding: Finding): string {
  return `agents-layout ${finding.rule} ${finding.path}: ${finding.what}. ${finding.fix}.`;
}
