import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");

/** These machines supply generated schemas outside the contracts package. */
export const CONTRACT_PATHS = [
  "packages/contracts",
  "packages/domain/work/machines/item.machine.json",
  "packages/domain/work/machines/stage_traversal.machine.json",
  "packages/domain/work/machines/task.machine.json",
  "packages/domain/runs/machines/run.machine.json",
] as const;

function defaultReadText(path: string): string | undefined {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return undefined;
  }
}

const STATEMENT =
  /^[ \t]*(?:import|export)\s+(type\s+)?(?:(\*(?:\s+as\s+[\w$]+)?|[\w$]+(?:\s*,\s*(?:\*\s+as\s+[\w$]+|\{[^}]*\}))?|\{[^}]*\})\s+from\s+)?["']([^"']+)["']/gm;
const ONLY_TYPE_BRACES =
  /^\{\s*type\s+[\w$]+(?:\s+as\s+[\w$]+)?(?:\s*,\s*type\s+[\w$]+(?:\s+as\s+[\w$]+)?)*\s*,?\s*\}$/;

function staticImportsIn(source: string): string[] {
  const found: string[] = [];
  for (const [, typeKeyword, bindings, specifier] of source.matchAll(STATEMENT)) {
    if (!specifier) continue;
    const typeOnly = Boolean(typeKeyword) || (bindings !== undefined && ONLY_TYPE_BRACES.test(bindings.trim()));
    if (!typeOnly) found.push(specifier);
  }
  return found;
}

function walkStaticImports(root: string, entry: string, readText: (path: string) => string | undefined): Set<string> {
  const paths = new Set<string>();
  const visited = new Set<string>();
  const toRepoPath = (abs: string) => relative(root, abs).split(sep).join("/");

  function visit(abs: string, explicit: boolean) {
    const rel = toRepoPath(abs);
    if (rel.startsWith("..") || rel === "packages/contracts" || rel.startsWith("packages/contracts/")) return;
    if (explicit) paths.add(rel);
    if (visited.has(rel)) return;
    visited.add(rel);
    const source = readText(abs);
    if (source === undefined) return;
    paths.add(rel);
    if (rel.endsWith(".json")) return;
    for (const specifier of staticImportsIn(source)) {
      if (!specifier.startsWith(".")) continue;
      const target = resolve(dirname(abs), specifier);
      if (/\.(?:ts|json)$/.test(specifier)) {
        visit(target, true);
      } else if (specifier.endsWith(".js")) {
        visit(target, false);
        visit(`${target.slice(0, -3)}.ts`, true);
      } else {
        for (const suffix of [".ts", ".js", "/index.ts", "/index.js"]) visit(`${target}${suffix}`, false);
      }
    }
  }

  visit(resolve(root, entry), true);
  return paths;
}

/** Repository-relative paths that trigger the client package release comparison. */
export function clientPackagePaths(
  root = ROOT,
  readText: (path: string) => string | undefined = defaultReadText,
): string[] {
  return ["packages/contracts", ...walkStaticImports(root, "scripts/apple-words.ts", readText)].sort();
}

export function touchesAny(changed: readonly string[], targets: readonly string[]): boolean {
  return changed.some((file) => targets.some((target) => file === target || file.startsWith(`${target}/`)));
}

export interface GitResult {
  readonly status: number | null;
  readonly stdout: string;
}

export interface CheckChangedContractsOptions {
  readonly root?: string;
  readonly env?: NodeJS.ProcessEnv;
  readonly readText?: (path: string) => string | undefined;
  readonly stderr?: (line: string) => void;
  readonly git?: (args: readonly string[], cwd: string) => GitResult;
  readonly pnpm?: (args: readonly string[], cwd: string, env: NodeJS.ProcessEnv) => number;
}

function defaultGit(args: readonly string[], cwd: string): GitResult {
  const { status, stdout } = spawnSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    maxBuffer: 64 * 1024 * 1024,
  });
  return { status, stdout: stdout ?? "" };
}

function defaultPnpm(args: readonly string[], cwd: string, env: NodeJS.ProcessEnv): number {
  const { status } = spawnSync("pnpm", args, { cwd, env, stdio: "inherit" });
  return status ?? 1;
}

export function checkChangedContracts({
  root = ROOT,
  env = process.env,
  readText = defaultReadText,
  stderr = (line) => console.error(line),
  git = defaultGit,
  pnpm = defaultPnpm,
}: CheckChangedContractsOptions = {}): number {
  // The factory supplies the pinned starting revision. For manual runs, use the same default as compat.
  const resolved = env.BASE
    ? git(["rev-parse", "--verify", "--end-of-options", `${env.BASE}^{commit}`], root)
    : git(["merge-base", "HEAD", "origin/main"], root);
  const base = resolved.status === 0 ? resolved.stdout.trim() : "";
  if (!base) {
    stderr(
      "Cannot find the starting commit for contract checks. Set BASE to the starting commit and rerun pnpm run check:changed.",
    );
    return 1;
  }

  const diff = git(["diff", "--name-only", "--no-renames", "-z", base, "--"], root);
  if (diff.status !== 0) return 1;
  const untracked = git(["ls-files", "--others", "--exclude-standard", "-z"], root);
  if (untracked.status !== 0) return 1;
  const changed = [...diff.stdout.split("\0"), ...untracked.stdout.split("\0")].filter(Boolean);
  if (changed.length === 0) return 0;

  const touchesContracts = touchesAny(changed, CONTRACT_PATHS);
  const touchesClient = touchesAny(changed, clientPackagePaths(root, readText));
  if (!touchesContracts && !touchesClient) return 0;

  let status = 0;
  if (touchesClient) {
    const { GH_TOKEN: _, CLIENT_ARCHIVE: __, ...withoutLogin } = env;
    const clientEnv: NodeJS.ProcessEnv = { ...withoutLogin, NODE_USE_ENV_PROXY: "1" };
    const code = pnpm(
      ["--filter", "@acharapakha/factory-contracts", "client-package", "check", "--allow-unfetched"],
      root,
      clientEnv,
    );
    if (code !== 0) status = code;
  }
  if (touchesContracts) {
    const contractsDir = join(root, "packages/contracts");
    const checkCode = pnpm(["run", "check"], contractsDir, env);
    if (checkCode !== 0) status = checkCode;
    const compatCode = pnpm(["run", "compat", "--base", base, "--allow-missing-oasdiff"], contractsDir, env);
    if (compatCode !== 0) status = compatCode;
  }
  return status;
}

if (import.meta.main) {
  process.exitCode = checkChangedContracts();
}
