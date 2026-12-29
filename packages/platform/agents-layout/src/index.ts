// Checks that `.agents` holds the one real copy of shared skills and agent files and that
// `.claude` only links to them. Read-only: it uses lstat and readlink and resolves links
// hop by hop inside the root, never following a link before checking it.

import { lstatSync, readdirSync, readFileSync, readlinkSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, join, posix, relative, resolve, sep } from "node:path";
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
const REAL_FOLDERS = new Set([AGENTS, SKILLS, CLAUDE, CLAUDE_SKILLS]);
const MAX_SYMLINK_HOPS = 40;

type LinkResolution =
  | { readonly status: "escape"; readonly raw: string }
  | { readonly status: "broken"; readonly raw: string }
  | { readonly status: "ok"; readonly raw: string; readonly targetRel: string; readonly targetKind: Kind };

function isInside(parent: string, child: string): boolean {
  const rel = relative(parent, child);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

function stripPrefix(target: string, prefix: string): string | undefined {
  if (target === prefix) return "";
  if (prefix === sep) return target.startsWith(sep) ? target.slice(1) : undefined;
  return target.startsWith(prefix + sep) ? target.slice(prefix.length + 1) : undefined;
}

function splitSegments(pathStr: string): string[] {
  return pathStr.split(/[\\/]+/).filter((part) => part !== "" && part !== ".");
}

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
  const resolvedRoot = resolve(root);
  const base = realpathSync(root);
  if (!statSync(base).isDirectory()) throw new Error(`${root} is not a directory`);
  const findings: Finding[] = [];
  const add = (rule: Rule, path: string, what: string, fix: string): void => {
    findings.push({ rule, path, what, fix });
  };

  const topKinds: Record<string, Kind | "absent"> = {};
  const entries: Entry[] = [];
  for (const top of [AGENTS, CLAUDE]) {
    const kind = kindOf(join(base, top));
    topKinds[top] = kind;
    if (kind === "dir") {
      entries.push({ path: top, kind });
      walk(base, top, entries);
    } else if (kind === "link") {
      entries.push({ path: top, kind });
    } else if (kind !== "absent") {
      throw new Error(`${top} is not a folder`);
    }
  }

  const entriesByPath = new Map<string, Entry>();
  for (const entry of entries) entriesByPath.set(entry.path, entry);

  function lookupKind(rel: string): Kind | "absent" {
    if (rel === "") return "dir";
    const indexed = entriesByPath.get(rel);
    if (indexed !== undefined) return indexed.kind;
    if (rel === AGENTS || (rel.startsWith(`${AGENTS}/`) && topKinds[AGENTS] === "dir")) return "absent";
    if (rel === CLAUDE || (rel.startsWith(`${CLAUDE}/`) && topKinds[CLAUDE] === "dir")) return "absent";
    const abs = join(base, rel);
    if (!isInside(base, abs)) return "absent";
    return kindOf(abs);
  }

  function resolveLink(linkRel: string): LinkResolution {
    const raw = readlinkSync(join(base, linkRel));
    const parentRel = posix.dirname(linkRel);
    let current = parentRel === "." ? [] : parentRel.split("/");
    let queue: string[] = [];

    const enqueueTarget = (target: string): boolean => {
      if (isAbsolute(target)) {
        const suffix = stripPrefix(target, base) ?? stripPrefix(target, resolvedRoot);
        if (suffix === undefined) return false;
        current = [];
        queue = [...splitSegments(suffix), ...queue];
        return true;
      }
      queue = [...splitSegments(target), ...queue];
      return true;
    };

    if (!enqueueTarget(raw)) return { status: "escape", raw };

    let hops = 1;
    while (queue.length > 0) {
      const part = queue.shift();
      if (part === undefined || part === "" || part === ".") continue;
      if (part === "..") {
        if (current.length === 0) {
          if (base === sep) continue;
          return { status: "escape", raw };
        }
        current.pop();
        continue;
      }
      current.push(part);
      const rel = current.join("/");
      const kind = lookupKind(rel);
      if (kind === "absent") return { status: "broken", raw };
      if (kind === "link") {
        hops += 1;
        if (hops > MAX_SYMLINK_HOPS) return { status: "broken", raw };
        const nextRaw = readlinkSync(join(base, rel));
        current.pop();
        if (!enqueueTarget(nextRaw)) return { status: "escape", raw };
      } else if (kind !== "dir" && queue.length > 0) {
        return { status: "broken", raw };
      }
    }

    const targetRel = current.join("/");
    const targetKind = lookupKind(targetRel);
    if (targetKind === "absent") return { status: "broken", raw };
    return { status: "ok", raw, targetRel, targetKind };
  }

  for (const entry of entries) {
    if (entry.kind === "link") checkLink(entry.path);
  }

  function checkLink(path: string): void {
    const resolved = resolveLink(path);
    if (resolved.status === "escape") {
      add("symlink-escape", path, `its target ${resolved.raw} leaves the repo`, "Point it at a path inside the repo");
    } else if (REAL_FOLDERS.has(path)) {
      add("broken-symlink", path, "it must be a real folder, not a symlink", "Replace it with a real folder");
    } else if (resolved.status === "broken") {
      add(
        "broken-symlink",
        path,
        `its target ${resolved.raw} is missing or loops`,
        "Remove it or point it at an existing path",
      );
    } else if (
      path.startsWith(`${CLAUDE}/`) &&
      isAbsolute(resolved.raw) &&
      (resolved.targetRel === AGENTS || resolved.targetRel.startsWith(`${AGENTS}/`))
    ) {
      const target = posix.relative(posix.dirname(path), resolved.targetRel);
      add(
        "absolute-symlink",
        path,
        "it links to .agents with an absolute target",
        `Replace it with the relative link ${target}`,
      );
    } else if (posix.dirname(path) === CLAUDE_SKILLS) {
      const expected = `${SKILLS}/${posix.basename(path)}`;
      if (resolved.targetRel !== expected || resolved.targetKind !== "dir") {
        add(
          "broken-symlink",
          path,
          `a skill link must resolve to the skill folder ${expected}`,
          `Point it at ../../${expected}`,
        );
      }
    } else if (path.startsWith(`${CLAUDE}/`)) {
      const expected = `${AGENTS}/${path.slice(CLAUDE.length + 1)}`;
      const counterpart = entriesByPath.get(expected);
      if (counterpart !== undefined) {
        const expectedTarget =
          counterpart.kind === "link"
            ? (() => {
                const cRes = resolveLink(expected);
                return cRes.status === "ok" ? { rel: cRes.targetRel, kind: cRes.targetKind } : undefined;
              })()
            : { rel: expected, kind: counterpart.kind };
        if (
          expectedTarget !== undefined &&
          (resolved.targetRel !== expectedTarget.rel || resolved.targetKind !== expectedTarget.kind)
        ) {
          add(
            "broken-symlink",
            path,
            `it resolves to ${resolved.targetRel}, not ${expected}`,
            `Point it at ${posix.relative(posix.dirname(path), expected)}`,
          );
        }
      }
    }
  }

  // `.claude/skills/<name>`: only links. Elsewhere in `.claude`: a real file that `.agents` also has,
  // or a real folder where `.agents` has a non-folder, is a duplicate or kind collision.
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
    } else if ((top !== "skills" || entry.path === CLAUDE_SKILLS) && !own.has(top)) {
      const counterpart = entriesByPath.get(`${AGENTS}/${inClaude}`);
      if (counterpart === undefined) continue;
      if (entry.kind === "file") {
        add(
          "duplicate-real-copy",
          entry.path,
          counterpart.kind === "dir"
            ? `a real file was found where ${AGENTS}/${inClaude} is a folder`
            : `a real file was found, and ${AGENTS}/${inClaude} holds the same path`,
          counterpart.kind === "dir"
            ? `Remove it or replace it with a folder matching ${AGENTS}/${inClaude}`
            : `Remove it and link ${posix.relative(posix.dirname(entry.path), `${AGENTS}/${inClaude}`)}`,
        );
      } else if (entry.kind === "dir" && counterpart.kind !== "dir") {
        add(
          "duplicate-real-copy",
          entry.path,
          `a real folder was found where ${AGENTS}/${inClaude} is a ${counterpart.kind}`,
          `Remove it and link ${posix.relative(posix.dirname(entry.path), `${AGENTS}/${inClaude}`)}`,
        );
      }
    }
  }

  let skills = 0;
  for (const entry of entries) {
    if (posix.dirname(entry.path) !== SKILLS || entry.kind !== "dir") continue;
    skills += 1;
    const name = posix.basename(entry.path);
    const md = `${entry.path}/SKILL.md`;
    if (entriesByPath.get(md)?.kind !== "file") {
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
    if (options.requireClaudeLinks && !entriesByPath.has(`${CLAUDE_SKILLS}/${name}`)) {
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
  return {
    findings,
    skills,
    sharedFiles,
    agentsPresent: topKinds[AGENTS] !== "absent",
    claudePresent: topKinds[CLAUDE] !== "absent",
  };
}

export function formatFinding(finding: Finding): string {
  return `agents-layout ${finding.rule} ${finding.path}: ${finding.what}. ${finding.fix}.`;
}

function usage(message: string): never {
  throw new Error(`${message}. Usage: cli.ts [--root <dir>] [--scope repo|user]`);
}

function main(argv: readonly string[], write: (line: string) => void): number {
  let root = process.cwd();
  let scope: "repo" | "user" = "repo";
  for (let index = 0; index < argv.length; index += 2) {
    const flag = argv[index];
    const value = argv[index + 1];
    if (value === undefined) usage(`${flag} needs a value`);
    if (flag === "--root") root = value;
    else if (flag === "--scope" && (value === "repo" || value === "user")) scope = value;
    else usage(`unknown argument ${flag} ${value}`);
  }
  const report = verifyAgentsLayout(root, { scope, requireClaudeLinks: true });
  if (report.findings.length > 0) {
    write(`${report.findings.map(formatFinding).join("\n")}\n`);
    return 1;
  }
  const absent = [
    ...(report.agentsPresent ? [] : ["no .agents folder"]),
    ...(report.claudePresent ? [] : ["no .claude folder"]),
  ];
  const counts = `${report.skills} skills, ${report.sharedFiles} shared files verified`;
  write(`agents-layout ok (${absent.length > 0 ? `${counts}; ${absent.join(", ")}` : counts})\n`);
  return 0;
}

export function runLayout(argv: readonly string[]) {
  let stdout = "";
  try {
    const status = main(argv, (line) => {
      stdout += line;
    });
    return { status, stdout, stderr: "" };
  } catch (error) {
    return { status: 2, stdout, stderr: `agents-layout: ${error instanceof Error ? error.message : String(error)}\n` };
  }
}
